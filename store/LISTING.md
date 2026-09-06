# Chrome Web Store submission pack

Copy these fields into the Chrome Web Store dashboard after producing the final release ZIP.
Files in `store/` are listing assets and are not included in the extension package.

## URLs

- Privacy policy: <https://mattstoebe.github.io/investor-sidecar/PRIVACY>
- Support: <https://github.com/mattstoebe/investor-sidecar/issues>

Confirm both URLs are public before submitting.

## Build the upload

```sh
npm ci
npm run test -- --run
npm run lint
npm run package
```

Upload `investor-sidecar-1.0.0.zip`. Do not upload a `.crx`, PEM file, source archive, or the
repository itself.

## Store listing

**Name** — must also be changed in `public/manifest.json` (`name`), which is what the store
indexes. Max 45 characters. The old name was pure brand and matched no search query; measured
2026-09-05, the extension did not appear in results for `real estate deal analyzer`,
`rental property calculator`, or `BRRRR`.

```text
Investor Sidecar: Real Estate Deal Analyzer
```

**Summary** — keep exactly aligned with `public/manifest.json` (`description`). Max 132
characters; this one is 126.

```text
Rental, BRRRR & flip deal analyzer for Zillow, Redfin & Homes.com. Cash flow, cap rate, CoC, DSCR, comps — free, no account.
```

**Category:** Productivity
**Language:** English (United States)

**Detailed description**

The first paragraph is the only part shown before "Read more", so it carries the search terms
and the reason to install. The live listing as of 2026-09-05 contained two typos ("direclty",
"cant bet trusted") — those are fixed here.

```text
Investor Sidecar is a free real estate deal analyzer for Zillow, Redfin, and Homes.com. Click Analyze on any listing and it lands in Chrome's side panel with cash flow, cap rate, cash-on-cash, and DSCR calculated at your own assumptions — rental, BRRRR, or fix-and-flip. No account, no signup.

Other tools jump straight from a house to a go/no-go score. Real estate investing is expensive and has a low margin of error, and a tool that blindly hands you a verdict can't be trusted. Instead we come alongside you with step-by-step speedups and analytics enrichments, so you reach the right decision faster.

Click Analyze on a listing to save it in Chrome's side panel. Investor Sidecar applies your financing and operating assumptions, while allowing overrides for an individual property. Saved properties can refresh their listing facts when you open their detail pages.

THREE STRATEGIES, ONE BOARD
• Buy and hold — cash flow, cap rate, cash-on-cash return, DSCR, and other rental metrics
• Fix and flip — rehab, ARV, holding and selling costs, profit, ROI, and maximum allowable offer
• BRRRR — refinance proceeds, cash left in the deal, post-refinance cash flow, and equity captured

PROPERTY RESEARCH
• Compare saved properties and sort by the metric that matters to you
• Add rent and sale comparables from any supported listing site
• Model a single monthly rent or a multifamily unit mix
• Refresh listing facts and available public or listing-reported property-tax information
• Show saved properties on supported listing-site maps

YOUR WORK, YOUR BROWSER
• Set global assumptions with per-property overrides
• Undo recent edits, comp removals, and property deletions
• Export a full Excel workbook: a portfolio sheet, one sheet per property, and a comps sheet, with live formulas you can keep editing
• Choose card metrics and use light or dark mode

COMING LATER
Live market-driven property analysis, suggested comps you confirm, and data enrichment alongside the tools above.

PRIVACY
Investor Sidecar has no accounts, analytics, advertising, or developer-operated data server. Saved properties, comparables, calculator inputs, preferences, and undo history are stored locally in Chrome. A first-use notice explains this before listing-page processing is enabled.

Investor Sidecar is an independent analysis tool and is not affiliated with Redfin, Zillow, or Homes.com. It does not provide financial advice. Listing data and calculated estimates may be incomplete or inaccurate; verify all information before making an investment decision.
```

## Privacy practices

**Single purpose**

```text
Investor Sidecar analyzes and compares real-estate investment scenarios for properties the user selects while browsing Redfin, Zillow, and Homes.com.
```

**Permission justifications**

| Permission | Justification |
| --- | --- |
| `storage` | Stores consent, selected properties and comparables, calculator assumptions, preferences, temporary comp-search state, and a short undo history locally so the calculator persists between sessions. |
| `sidePanel` | Displays the calculator alongside the supported listing site. |
| Access to `*.redfin.com`, `*.zillow.com`, and `*.homes.com` | Adds user-facing analysis and comp controls, reads selected listing facts, refreshes tracked properties from detail pages, and displays saved-property markers on supported pages. |

**Remote code:** No. All executable code is included in the uploaded package. The extension
does not download or execute JavaScript or WebAssembly from a remote source.

**Data disclosures**

Select every dashboard category that covers the following behavior, even though the data is
stored locally:

- **Website content:** yes — property listings, details, tax facts, and comparables.
- **Web history / site URLs:** yes — supported listing URLs are used and saved with properties.
- **Financial information:** yes — property prices and user-entered financing, rent, expense,
  rehab, resale, and refinance assumptions are used for calculations. No bank, payment-card,
  credit-report, or account data is requested.
- **User-provided content or form data:** yes, if offered as a category — calculator inputs and
  optional unit labels are saved locally.
- **Authentication, communications, health, contacts, and device location:** no.

Affirm the Limited Use certifications: no sale or unapproved transfer, no unrelated use, no
advertising use, no creditworthiness or lending use, and no human access to locally stored
data. Use the published privacy-policy URL.

## Graphic assets

Required:

- 128×128 extension icon in the ZIP — already supplied by `public/images/icon-128.png`.
- Three 1280×800 screenshots — supplied as `screenshot-01-overview.jpg`,
  `screenshot-02-strategies.jpg`, and `screenshot-03-unit-rents.jpg`.
- One 440×280 small promotional image — supplied as `promo-small-440x280.png`.

Recommended screenshot set:

1. Side panel beside a supported search-results page with several analyzed properties.
2. Mixed buy-and-hold, flip, and BRRRR properties with the strategy selector visible.
3. Multifamily unit rents and rent comparables.
4. Expanded property assumptions and enriched listing facts.
5. An Analyze button visible on a supported listing detail page.

Use the final unpacked build, realistic public listings, no private information, and no claims
of endorsement by the listing sites.

## Submission

1. Upload the final ZIP.
2. Complete Listing, Privacy practices, Distribution, and Test instructions.
3. Choose **Public** visibility and **deferred publishing**.
4. Tell reviewers to open the side panel, accept the first-use disclosure, and test Analyze
   on any public Redfin, Zillow, or Homes.com listing.
5. Submit for review. After approval, install the Web Store build, smoke-test it, then publish.
