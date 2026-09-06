/**
 * Zillow site adapter.
 *
 * Built from one live recon pass (see docs/zillow-recon.md), so the selectors here
 * are verified against exactly one for-sale detail page and one results page. Treat
 * anything beyond that as unproven -- particularly condos, new construction and
 * off-market listings.
 *
 * Notable differences from Redfin found during recon:
 *  - Property id is "<digits>_zpid", not a trailing all-digits segment.
 *  - Zillow uses data-testid, not data-test. Its CSS class names are hashed
 *    styled-components output and change between deploys, so nothing here keys off
 *    a class name.
 *  - __NEXT_DATA__ is large (~188KB) but only carries geo and zpid -- not price,
 *    beds, baths or address -- so it's used only as a geo source.
 *  - The ld+json RealEstateListing blob had a real numeric offers.price but its
 *    address/geo/floorSize subfields were absent, so it's used only for price.
 */
var ZillowAdapter = (function () {
  const P = SidecarParsers;

  /**
   * Geo from the embedded __NEXT_DATA__ blob. The keys are present but nested
   * unpredictably, so rather than guessing a path this scans for the first
   * plausible lat/long pair. Bounded to continental-ish ranges to avoid latching
   * onto some unrelated coordinate pair elsewhere in the payload.
   */
  function geoFromNextData(propertyID) {
    const el = document.getElementById('__NEXT_DATA__');
    if (!el?.textContent) return null;

    let data;
    try {
      data = JSON.parse(el.textContent);
    } catch {
      return null;
    }

    const validPair = (node) => {
      const latitude = Number(node?.latitude);
      const longitude = Number(node?.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
      if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
      if (latitude === 0 && longitude === 0) return null;
      return { latitude, longitude };
    };

    // A Next payload can include nearby listings, so the critical invariant is that
    // latitude and longitude come from the *same* object -- reading the first of each
    // independently (as this used to) can silently combine two different houses.
    //
    // Preferred: a coordinate pair inside the subtree belonging to this zpid.
    const walkScoped = (node, belongsToProperty = false) => {
      if (!node || typeof node !== 'object') return null;
      const isCurrentProperty = belongsToProperty || String(node.zpid ?? '') === String(propertyID);
      if (isCurrentProperty) {
        const pair = validPair(node);
        if (pair) return pair;
      }
      for (const value of Object.values(node)) {
        const found = walkScoped(value, isCurrentProperty);
        if (found) return found;
      }
      return null;
    };

    // Deliberately no unscoped fallback. A coordinate pair that isn't tied to this
    // zpid might belong to a neighbouring listing in the same payload, and feeding
    // the wrong location to the rent service yields an estimate for the wrong
    // neighbourhood that looks entirely authoritative. Returning null instead leaves
    // rent visibly unavailable, which the panel already surfaces, and leaves the door
    // open to geocoding the address properly.
    return walkScoped(data);
  }

  /** A newer Zillow template can put the subject geo in its scoped ld+json listing. */
  function geoFromLdJson(propertyID) {
    if (!propertyID) return null;
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      let parsed;
      try {
        parsed = JSON.parse(script.textContent);
      } catch {
        continue;
      }
      const candidates = Array.isArray(parsed)
        ? parsed
        : (Array.isArray(parsed?.['@graph']) ? parsed['@graph'] : [parsed]);
      for (const candidate of candidates) {
        const identity = String(candidate?.url ?? candidate?.['@id'] ?? '');
        if (!identity.includes(`${propertyID}_zpid`)) continue;
        const latitude = Number(candidate?.geo?.latitude);
        const longitude = Number(candidate?.geo?.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
        if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue;
        if (latitude === 0 && longitude === 0) continue;
        return { latitude, longitude };
      }
    }
    return null;
  }

  /**
   * Geo for a results-page card, from the search payload embedded in __NEXT_DATA__.
   *
   * A card's own DOM carries no coordinates at all (verified live, docs/map-linking.md
   * §2) -- unlike the detail page, whose blob is scoped to the one property on screen,
   * this one lists every result, so it's matched by zpid the same way geoFromNextData
   * scopes itself. Measured shape (docs/map-linking.md §1.2):
   * __NEXT_DATA__.props.pageProps.searchPageState.cat1.searchResults.listResults, an
   * array of records carrying zpid and latLong. mapResults exists on the same payload
   * but was empty on the page measured, so it isn't used as a source here.
   */
  function geoFromListResults(propertyID) {
    if (!propertyID) return null;
    const el = document.getElementById('__NEXT_DATA__');
    if (!el?.textContent) return null;

    let data;
    try {
      data = JSON.parse(el.textContent);
    } catch {
      return null;
    }

    const listResults =
      data?.props?.pageProps?.searchPageState?.cat1?.searchResults?.listResults;
    if (!Array.isArray(listResults)) return null;

    const record = listResults.find((r) => String(r?.zpid ?? '') === String(propertyID));
    if (!record) return null;

    // latLong is the shape measured live; lat/lng covers the alternate spelling
    // Zillow's own API has used elsewhere, so a minor payload drift doesn't silently
    // regress this back to null.
    const latitude = Number(record.latLong?.latitude ?? record.latLong?.lat);
    const longitude = Number(record.latLong?.longitude ?? record.latLong?.lng);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
    if (latitude === 0 && longitude === 0) return null;

    return { latitude, longitude };
  }

  function mapBoundsFromUrl() {
    let raw;
    try {
      raw = new URL(window.location.href).searchParams.get('searchQueryState');
    } catch {
      return null;
    }
    if (!raw) return null;

    let bounds;
    try {
      bounds = JSON.parse(raw)?.mapBounds;
    } catch {
      return null;
    }
    const north = Number(bounds?.north);
    const south = Number(bounds?.south);
    const east = Number(bounds?.east);
    const west = Number(bounds?.west);
    if (![north, south, east, west].every(Number.isFinite)) return null;
    if (north === south || east === west) return null;
    if (Math.abs(north) > 90 || Math.abs(south) > 90
        || Math.abs(east) > 180 || Math.abs(west) > 180) return null;
    return { north, south, east, west };
  }

  let coldProjection = null;
  let coldProjectionContainer = null;
  let coldProjectionPath = null;
  let coldProbePromise = null;
  let coldProbeAttempted = false;

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function probeMarkerFor(card, geo, container) {
    const alreadyHovered = new Set(container.querySelectorAll('.is-hovered'));
    card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await wait(150);
    const hovered = [...container.querySelectorAll('.is-hovered')]
      .find((el) => !alreadyHovered.has(el));
    const containerRect = container.getBoundingClientRect();
    const markerRect = hovered?.getBoundingClientRect();
    card.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    if (!markerRect) return null;
    return {
      lat: geo.latitude,
      lon: geo.longitude,
      x: markerRect.left - containerRect.left + markerRect.width / 2,
      y: markerRect.top - containerRect.top + markerRect.height / 2
    };
  }

  function startColdProjectionProbe(container) {
    const path = window.location.pathname;
    if (coldProjectionContainer !== container || coldProjectionPath !== path) {
      coldProjection = null;
      coldProjectionContainer = container;
      coldProjectionPath = path;
      coldProbePromise = null;
      coldProbeAttempted = false;
    }
    if (coldProjection || coldProbePromise || coldProbeAttempted) return;
    if (document.visibilityState === 'hidden'
        || !container.querySelector('.streamlined-marker-container')) return;

    const candidates = [];
    for (const card of document.querySelectorAll('article[id^="zpid_"]')) {
      const propertyID = P.zillowPropertyId(P.pathnameOf(cardHref(card), window.location.origin))
        ?? card.id?.match(/zpid_(\d+)/)?.[1] ?? null;
      const geo = geoFromListResults(propertyID);
      if (geo) candidates.push({ card, geo });
    }
    if (candidates.length < 2) return;

    let pair = [candidates[0], candidates[1]];
    let spread = -1;
    for (let i = 0; i < candidates.length - 1; i++) {
      for (let j = i + 1; j < candidates.length; j++) {
        const distance = Math.hypot(
          candidates[i].geo.latitude - candidates[j].geo.latitude,
          candidates[i].geo.longitude - candidates[j].geo.longitude
        );
        if (distance > spread) {
          spread = distance;
          pair = [candidates[i], candidates[j]];
        }
      }
    }

    coldProbeAttempted = true;
    coldProbePromise = (async () => {
      const probes = [];
      for (const candidate of pair) {
        const probe = await probeMarkerFor(candidate.card, candidate.geo, container);
        if (probe) probes.push(probe);
      }
      if (probes.length === 2
          && coldProjectionContainer === container
          && coldProjectionPath === path) {
        coldProjection = SidecarGeoProjection.fit(probes[0], probes[1]);
      }
    })().finally(() => {
      coldProbePromise = null;
    });
  }

  /** Price from the RealEstateListing ld+json blob -- the one field it reliably carries. */
  function priceFromLdJson(propertyID) {
    // Scoped to the zpid we're actually capturing, for the same reason geoFromNextData is.
    // Both sites are SPAs and Next.js leaves server-rendered head scripts in place across
    // client-side navigations, so the first RealEstateListing blob on the page can describe
    // the listing the user came *from*. Taking it unscoped -- and preferring it over the
    // rendered price -- meant a capture could pair listing A's price with listing B's
    // address, which is exactly the confident-wrong-number this adapter exists to avoid.
    // Measured live: the blob carries a full "url" containing "<zpid>_zpid".
    if (!propertyID) return null;
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      let parsed;
      try {
        parsed = JSON.parse(script.textContent);
      } catch {
        continue;
      }
      const obj = Array.isArray(parsed) ? parsed[0] : parsed;
      if (!String(obj?.['@type'] ?? '').includes('RealEstateListing')) continue;
      // No identifying url means we can't prove it's this listing, so we don't trust it.
      const identity = String(obj?.url ?? obj?.['@id'] ?? '');
      if (!identity.includes(`${propertyID}_zpid`)) continue;
      const price = Number(obj?.offers?.price);
      if (Number.isFinite(price) && price > 0) return String(price);
    }
    return null;
  }

  const cardHref = (card) =>
    card?.querySelector('a[href*="/homedetails/"], a[href*="/apartments/"]')?.getAttribute('href') ?? null;

  /**
   * The "save"/heart control inside an action row, whichever way this template spells it.
   * Zillow's class names are hashed, so every candidate here is a testid or an accessible
   * name -- the two things that survive a deploy.
   *
   * Used to anchor our button beside a control the page itself treats as an action, rather
   * than at whichever end of the row happens to come last.
   */
  function findSaveControl(root) {
    if (!root) return null;
    const byAttribute = root.querySelector('[data-testid="save-button"]')
      ?? root.querySelector('[data-testid*="save"]')
      ?? root.querySelector('[data-testid*="favorite"]')
      ?? root.querySelector('button[aria-label*="save" i]')
      ?? root.querySelector('button[aria-label*="favorite" i]');
    if (byAttribute) return byAttribute;

    // Last resort: the visible label. Matched exactly, not as a substring, so "Save this
    // search" or "Saved homes" can't win over the control we actually want.
    for (const button of root.querySelectorAll('button')) {
      if (/^saved?$/i.test(button.textContent?.trim() ?? '')) return button;
    }
    return null;
  }

  /**
   * Walks up from `descendant` to whichever direct child of `row` contains it.
   *
   * Needed because the control we want to sit beside is not itself a child of the row:
   * on the showcase template the row is a <ul> and Save is a <button> inside an <li>.
   * Appending next to the button put us inside that <li>, where it stacked below Save
   * instead of sitting alongside it.
   */
  function rowItemContaining(row, descendant) {
    let node = descendant;
    while (node && node.parentElement !== row) node = node.parentElement;
    return node;
  }

  /**
   * The list of action links (Save / Share / More) as an injection point, if this template
   * renders one. Returns the list itself as the container so our button becomes a peer of
   * those items rather than a child of one.
   */
  function actionLinksTarget(root) {
    const list = root?.querySelector('[data-testid="action-bar-links-container"]');
    if (!list) return null;
    const save = findSaveControl(list);
    const item = save ? rowItemContaining(list, save) : null;
    return { container: list, insertAfter: item, position: 'append' };
  }

  function zillowFactPairs() {
    const pairs = [];
    const seen = new Set();
    for (const item of document.querySelectorAll('[data-testid="fact-category"] li')) {
      const text = (item.textContent ?? '').replace(/\s+/g, ' ').trim();
      const match = text.match(/^([^:]{1,80}):\s*(.+)$/);
      if (!match) continue;
      const label = match[1].trim();
      const value = match[2].trim();
      const key = `${label}\u0000${value}`;
      if (!seen.has(key)) {
        seen.add(key);
        pairs.push({ label, value });
      }
    }
    return pairs.slice(0, 100);
  }

  function zillowHoaAmount(extraFacts) {
    const modules = [
      document.querySelector('[data-testid="facts-and-features-module"]'),
      document.querySelector('[data-testid="facts-and-features"]')
    ].filter(Boolean);
    for (const module of modules) {
      const amount = P.parseHoa(module.textContent);
      if (amount !== null) return amount;
    }

    // Fact rows have already proved their subject with the label, so their value may be
    // a bare "$425/month" and can safely use the money parser instead of parseHoa.
    const hoaFact = extraFacts.find((entry) =>
      /^(?:monthly\s+)?hoa(?:\s+(?:fee|fees|due|dues|assessment|assessments))?$/i.test(entry.label)
    );
    const factAmount = P.parseMoneyAmount(hoaFact?.value);
    if (factAmount !== null) return factAmount;

    // Payment breakdown exposes the listing HOA as a monthly input on templates where
    // Facts & features omits it. Scope the fallback to an explicitly HOA-labelled input.
    for (const input of document.querySelectorAll('input')) {
      const associatedLabel = input.id
        ? [...document.querySelectorAll('label')].find((candidate) => candidate.htmlFor === input.id)
        : null;
      const label = input.getAttribute('aria-label')
        ?? associatedLabel?.textContent
        ?? '';
      if (!/hoa/i.test(label) || !/(?:month|monthly|\/mo)/i.test(label)) continue;
      const amount = P.parseMoneyAmount(input.value);
      if (amount !== null) return amount;
    }
    return null;
  }

  function zillowTaxDetails(extraFacts) {
    const history = [];
    for (const table of document.querySelectorAll('table')) {
      const header = table.querySelector('tr')?.textContent ?? '';
      if (!/Property taxes/i.test(header) || !/Tax assessment/i.test(header)) continue;
      for (const row of table.querySelectorAll('tr')) {
        const cells = [...row.querySelectorAll('th, td')]
          .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim());
        const year = Number(cells[0]);
        if (!Number.isInteger(year) || cells.length < 3) continue;
        history.push({
          year,
          annualAmount: P.parseMoneyAmount(cells[1]),
          assessedValue: P.parseMoneyAmount(cells[2])
        });
      }
      break;
    }
    history.sort((a, b) => b.year - a.year);

    const fact = (pattern) => extraFacts.find((entry) => pattern.test(entry.label))?.value ?? null;
    const summaryAnnual = P.parseMoneyAmount(fact(/annual tax amount/i));
    const summaryAssessment = P.parseMoneyAmount(fact(/tax assessed value/i));
    const latestWithTax = history.find((entry) => Number.isFinite(entry.annualAmount));
    const estimatedMonthlyAmount = P.parseMoneyAmount(
      document.querySelector('[data-testid="legend-propertyTax"]')?.textContent
    );
    if (!latestWithTax && summaryAnnual === null && estimatedMonthlyAmount === null) return null;

    return {
      annualAmount: latestWithTax?.annualAmount ?? summaryAnnual,
      year: latestWithTax?.year ?? null,
      assessedValue: summaryAssessment ?? latestWithTax?.assessedValue ?? null,
      estimatedMonthlyAmount,
      sourceKind: latestWithTax || summaryAnnual !== null ? 'public-history' : 'payment-estimate',
      sourceLabel: latestWithTax || summaryAnnual !== null
        ? 'Zillow public tax history'
        : 'Zillow payment estimate',
      annualSourceLabel: latestWithTax || summaryAnnual !== null
        ? 'Zillow public tax history'
        : null,
      estimatedSourceLabel: estimatedMonthlyAmount !== null
        ? 'Zillow payment estimate'
        : null,
      history: history.slice(0, 10)
    };
  }

  function zillowListingDetails() {
    const extraFacts = zillowFactPairs();
    const fact = (pattern) => extraFacts.find((entry) => pattern.test(entry.label))?.value ?? null;
    const yearBuiltRaw = P.firstNumber(fact(/year built/i));
    const yearBuilt = yearBuiltRaw === null ? null : Number(yearBuiltRaw);
    const lotText = fact(/lot size/i);
    const lotRaw = P.firstNumber(lotText);
    const lotNumber = lotRaw === null ? null : Number(lotRaw);
    const lotSizeSqft = lotText && /acre/i.test(lotText) && Number.isFinite(lotNumber)
      ? Math.round(lotNumber * 43560)
      : (Number.isFinite(lotNumber) ? lotNumber : null);
    const description = P.firstUsable([
      document.querySelector('[data-testid="description"]'),
      document.querySelector('[data-testid="home-description"]'),
      document.querySelector('[data-testid="home-description-text-description"]')
    ])?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const mlsId = document.title.match(/MLS\s*#\s*([A-Z0-9-]+)/i)?.[1] ?? null;
    const daysText = fact(/days on zillow|days on market/i)
      ?? document.querySelector('[data-testid="days-on-zillow"]')?.textContent;

    return {
      listingStatus: /\/\s*mo/i.test(document.querySelector('[data-testid="price"]')?.textContent ?? '')
        ? 'rental' : 'active',
      propertyType: fact(/home type|property type/i),
      yearBuilt: Number.isInteger(yearBuilt) ? yearBuilt : null,
      lotSizeSqft,
      parkingSpaces: Number(P.firstNumber(fact(/parking|garage/i))) || null,
      stories: Number(P.firstNumber(fact(/stories|levels/i))) || null,
      daysOnMarket: Number(P.firstNumber(daysText)) || null,
      mlsId,
      brokerage: fact(/listed by|brokerage/i),
      description,
      tax: zillowTaxDetails(extraFacts),
      extraFacts
    };
  }

  return {
    id: 'zillow',

    matchesHost(hostname) {
      return /(^|\.)zillow\.com$/i.test(hostname);
    },

    /**
     * Whether this detail page is a rental listing. Checked against the *rendered*
     * price text, not extractFromDetailPage's own `price` field: that field prefers a
     * RealEstateListing ld+json blob's `offers.price` when one exists, and verified
     * live, Zillow publishes exactly that for a rental listing too -- a clean number
     * with no "/mo" suffix, which is the one signal a rental's price carries.
     * Content.js uses this to withhold the ordinary Analyze button outside comp mode.
     */
    isRentalDetailPage() {
      return /\/\s*mo/i.test(document.querySelector('[data-testid="price"]')?.textContent || '');
    },

    /**
     * A zpid in the *page's own path* is the detail-page signal. A results page links
     * to /homedetails/ but its own URL never contains "<digits>_zpid", so this can't
     * confuse the two.
     *
     * This used to additionally require desktop-action-bar or bed-bath-sqft-facts.
     * Zillow has at least one other detail template -- "showcase" listings, verified
     * live on a Chicago high-rise condo -- where neither exists. Those pages were
     * classified as results pages, so the house itself got no Analyze button while
     * nine appeared on the similar-homes cards below it.
     */
    isDetailPage() {
      return Boolean(P.zillowPropertyId(window.location.pathname));
    },

    /**
     * Ordered fallbacks. desktop-action-bar only exists at desktop widths: with the
     * side panel open the viewport is narrow enough that Zillow switches to its
     * mobile layout, where the only action bar is [data-testid="mobile-action-bar"]
     * and the desktop one is absent entirely (verified live). Keying solely on the
     * desktop bar meant no Analyze button in exactly the situation the extension is
     * used in -- panel open. The header fallbacks keep the button near the price
     * rather than in a floating mobile bar.
     */
    detailInjectionTarget() {
      // The Save/Share/More list, wherever the template puts it. Measured on the showcase
      // page: a <ul data-testid="action-bar-links-container"> laid out row-reverse inside
      // showcase-action-bar-container. Appending to that outer container instead dropped
      // our button beside the back arrow at the far end of the bar.
      const links = actionLinksTarget(document);
      if (links) return links;

      const target = P.firstUsable([
        document.querySelector('[data-testid="desktop-action-bar"]'),
        document.querySelector('[data-testid="desktop-actions-container"]'),
        // "showcase" listing template -- measured 1248x120 and rendered.
        document.querySelector('[data-testid="showcase-action-bar-container"]'),
        document.querySelector('[data-testid="action-bar-container"]'),
        document.querySelector('[data-testid="action-bar"]'),
        document.querySelector('[data-testid="price"]')?.parentElement,
        document.querySelector('[data-testid="bed-bath-sqft-facts"]')?.parentElement,
        document.querySelector('[data-testid="desktop-bed-bath-sqft"]')?.parentElement,
        document.querySelector('h1')?.parentElement,
        document.querySelector('[data-testid="mobile-action-bar"]')
      ]);
      if (!target) return null;

      // Alongside the save control when this template exposes one, so we inherit its
      // alignment in the row rather than trailing whatever happens to be last.
      const save = findSaveControl(target);
      const item = save ? rowItemContaining(target, save) : null;
      return { container: target, insertAfter: item, position: 'append' };
    },

    extractFromDetailPage() {
      const propertyID = P.zillowPropertyId(window.location.pathname);
      if (!propertyID) return null;

      // Prefer the structured price -- it's a clean number rather than rendered text --
      // but only the blob proven to belong to this zpid. Falls back to the rendered price,
      // which is always about the listing on screen.
      const price = priceFromLdJson(propertyID)
        ?? document.querySelector('[data-testid="price"]')?.textContent?.trim()
        ?? null;

      // Template-dependent: the standard page uses bed-bath-sqft-facts, showcase pages
      // use desktop-/mobile-bed-bath-sqft. All render the same unpunctuated string.
      const factsText =
        document.querySelector('[data-testid="bed-bath-sqft-facts"]')?.textContent
        ?? document.querySelector('[data-testid="desktop-bed-bath-sqft"]')?.textContent
        ?? document.querySelector('[data-testid="mobile-bed-bath-sqft"]')?.textContent
        ?? '';
      const facts = P.parseBedBathSqft(factsText);

      // Zillow puts the street address in the page h1; the rest of the locality is
      // adjacent. Fall back to the document title, which is "<address> | ... | Zillow".
      const h1 = document.querySelector('h1')?.textContent?.trim() ?? null;
      const titleAddress = document.title.split('|')[0]?.trim() ?? null;
      // Detail-page h1 is often street-only. Prefer the title only when it carries
      // the state + ZIP the local tax/rent services need.
      const address = titleAddress && /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/.test(titleAddress)
        ? titleAddress
        : h1;

      const details = zillowListingDetails();
      const hoa = zillowHoaAmount(details.extraFacts ?? []);
      const geo = geoFromNextData(propertyID) ?? geoFromLdJson(propertyID);

      if (!address || !price) return null;

      return {
        source: 'zillow',
        address,
        price,
        beds: facts.beds,
        baths: facts.baths,
        sqft: facts.sqft,
        propertyID,
        url: window.location.href,
        latitude: geo?.latitude ?? null,
        longitude: geo?.longitude ?? null,
        hoa,
        details
      };
    },

    /** Zillow's ld+json rental price is a bare number; retain the rendered /mo and +. */
    detailCompFacts() {
      const price = document.querySelector('[data-testid="price"]')?.textContent?.trim() ?? null;
      if (!/(?:\/\s*mo|per\s+month)/i.test(price ?? '')) return null;
      return { amountText: price, priceLabel: null, soldDateText: '' };
    },

    /** Results-page cards are <article id="zpid_NNNN">; [data-test="property-card"] matched nothing. */
    findCardElements() {
      return [...document.querySelectorAll('article[id^="zpid_"]')];
    },

    isInjectableCard(card) {
      if (!card) return false;
      // Exact-price apartment cards are usable rent comps too. The driver separately
      // rejects "+" starting prices, "Price on request", and coordinate pseudo-ids.
      // Ads have neither a homedetails nor an apartments link.
      return Boolean(cardHref(card));
    },

    cardInjectionTarget(card) {
      // Sit alongside the card's own save/actions control when present, else append
      // to the price row so we end up somewhere visible rather than off-layout.
      const actions = card.querySelector('[data-testid="property-card-actions-btn"]')
        ?? card.querySelector('[data-testid="property-card-save"]')
        ?? card.querySelector('[data-testid="property-card-save-button"]');
      if (actions?.parentElement) {
        return { container: actions.parentElement, insertAfter: actions };
      }
      const price = card.querySelector('[data-testid="property-card-price"]');
      if (price?.parentElement) {
        return { container: price.parentElement, insertAfter: price };
      }
      return { container: card, insertAfter: null };
    },

    extractFromCard(card) {
      if (!card) return null;
      const href = cardHref(card);
      const propertyID = P.zillowPropertyId(P.pathnameOf(href, window.location.origin))
        // The <article> id itself carries the zpid, as a last resort.
        ?? card.id?.match(/zpid_(\d+)/)?.[1]
        ?? null;

      // separatedText, not textContent: the card's price element runs straight into its
      // bed count ("$750,0002 bds"), which had every card reporting beds as "0002".
      const facts = P.parseBedBathSqft(P.separatedText(card));
      const geo = geoFromListResults(propertyID);

      return {
        source: 'zillow',
        address: card.querySelector('[data-testid="property-card-address-link"]')?.textContent?.trim()
          ?? card.querySelector('address')?.textContent?.trim()
          ?? null,
        price: card.querySelector('[data-testid="property-card-price"]')?.textContent?.trim() ?? null,
        beds: facts.beds,
        baths: facts.baths,
        sqft: facts.sqft,
        propertyID,
        url: P.absoluteUrl(href, window.location.origin),
        // Falls back to null (rather than throwing) when this card's zpid isn't in the
        // search payload's listResults -- e.g. mapResults-only pins, which carry no geo
        // on the page measured (docs/map-linking.md §1.2). The rent API and the map-pin
        // feature both already degrade gracefully without coordinates.
        latitude: geo?.latitude ?? null,
        longitude: geo?.longitude ?? null,
        hoa: null
      };
    },

    extraInjectionTargets() {
      return [];
    },

    /**
     * Comp-mode extras for a results-page card. Zillow carries no separate price-label
     * text the way Redfin does -- a non-disclosure-state sold price just renders the
     * literal "$--", which parseCompAmount already treats as null -- so priceLabel is
     * always null here; the caller infers 'sold' whenever an amount actually parses.
     * soldDateText is the card's own text, best-effort: no Zillow sold-date selector has
     * been verified live yet (see docs/zillow-recon.md).
     */
    compFacts(card) {
      if (!card) return null;
      return {
        amountText: card.querySelector('[data-testid="property-card-price"]')?.textContent?.trim() ?? null,
        priceLabel: null,
        soldDateText: P.separatedText(card)
      };
    },

    // Zillow's own class names are hashed and unusable, so our button carries only
    // our own classes and relies on the self-contained styles in content.js.
    cardButtonClassName: 'bp-CalculatorExtension sidecar-Button--icon',
    detailButtonClassName: 'bp-CalculatorExtension sidecar-Button--action',
    detailWrapperClassName: 'sidecar-ActionWrapper',

    mapPinContainer() {
      const layers = document.querySelectorAll('.zillow-map-layer');
      for (const layer of layers) {
        if (layer.querySelector('.streamlined-marker-container')) return layer;
      }
      return layers[0] ?? null;
    },

    mapClipElement() {
      return document.querySelector('#search-page-map');
    },

    mapPinAnchorOffset() {
      return { dx: 0, dy: 0 };
    },

    buildMapProjection() {
      const container = this.mapPinContainer();
      const clipEl = this.mapClipElement();
      const bounds = mapBoundsFromUrl();
      if (!container || !clipEl) return null;

      const clip = clipEl.getBoundingClientRect();
      if (!clip.width || !clip.height) return null;
      if (!bounds) {
        startColdProjectionProbe(container);
        return coldProjection
          ? { container, fit: coldProjection, clip, anchor: this.mapPinAnchorOffset() }
          : null;
      }
      const origin = container.getBoundingClientRect();
      const fit = SidecarGeoProjection.fit(
        { lat: bounds.north, lon: bounds.west, x: clip.left - origin.left, y: clip.top - origin.top },
        { lat: bounds.south, lon: bounds.east, x: clip.right - origin.left, y: clip.bottom - origin.top }
      );
      return fit
        ? { container, fit, clip, anchor: this.mapPinAnchorOffset() }
        : null;
    },

    /** Projects a (lat, lon) through a projection built by buildMapProjection(). */
    projectPoint(projection, lat, lon) {
      return projection ? SidecarGeoProjection.project(projection.fit, lat, lon) : null;
    },

    diagnostics() {
      return {
        cards: document.querySelectorAll('article[id^="zpid_"]').length,
        detailPage: this.isDetailPage(),
        detailTarget: !!this.detailInjectionTarget(),
        zpid: P.zillowPropertyId(window.location.pathname),
        hasNextData: !!document.getElementById('__NEXT_DATA__'),
        ldJsonPrice: priceFromLdJson(P.zillowPropertyId(window.location.pathname)),
        listResultsCount: (() => {
          const el = document.getElementById('__NEXT_DATA__');
          if (!el?.textContent) return 0;
          try {
            const data = JSON.parse(el.textContent);
            const results = data?.props?.pageProps?.searchPageState?.cat1?.searchResults?.listResults;
            return Array.isArray(results) ? results.length : 0;
          } catch {
            return 0;
          }
        })(),
        mapPinContainer: !!this.mapPinContainer()
      };
    }
  };
})();
