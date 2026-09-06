# Demo mode: guided first analysis

_Design proposal, 2026-09-05. Based on a code and narrow-panel audit of the released extension,
the existing comp workflow, and external onboarding/accessibility research._

## Decision in one sentence

Add a persistent **Demo mode** switch at the top of the side panel, default it on for new
installs, and use it to guide the user through one real buy-and-hold analysis in context: add a
property, build a rent opinion from comps, resolve any missing assumption, and interpret the
result.

This is a guide over the real product. It does not load a sample property, invent data, or create
a separate calculator whose behavior can drift from the normal workflow.

## Why this is the right intervention

The product has a discoverability problem, not a missing-capability problem.

The released flow currently asks a new user to infer all of the following:

1. The useful first action happens on Redfin, Zillow, or Homes.com, not in the panel.
2. **Analyze** on a listing saves the property to the panel.
3. A saved property's sections are interactive even though most initially look like summary rows.
4. Rent evidence is inside the collapsed **Rent** section.
5. The colored Redfin, Zillow, and Homes links start a special comp-capture session in another
   page context.
6. Purple listing buttons now mean “add as a comp,” not “analyze this property.”
7. The comp average can drive the working rent, but the user may override it.
8. A neutral result can be caused by another unresolved input, especially property tax.

The code supports this entire journey, but the interface does not make the journey visible. The
empty state currently says only “No houses selected. Add a house to see details here.” The panel
then puts **Global Parameters** ahead of the work, and **Find rent comps** is unavailable until a
user opens the correct card and section. In the 320–440 px harness, a multi-rent comp workflow is
already dense enough that adding a conventional tooltip tour would cover or displace the controls
being explained.

This diagnosis lines up with the research:

- Up-front tutorials require people to remember information before it is relevant. Contextual
  help is more effective because it appears during the related task. Nielsen Norman Group also
  found no task-success advantage for a skippable mobile tutorial in the study it reports
  ([onboarding tutorials vs. contextual help](https://www.nngroup.com/articles/onboarding-tutorials/),
  [mobile tutorials](https://www.nngroup.com/articles/mobile-tutorials/)).
- Recognition is preferable to recall; the interface should show the next applicable action
  rather than teach the entire product in advance
  ([recognition rather than recall](https://media.nngroup.com/media/articles/attachments/Heuristic_6_compressed.pdf)).
- Visible current state and progress help people choose the next action and trust the result
  ([visibility of system status](https://www.nngroup.com/articles/visibility-system-status/)).
- Progressive disclosure is appropriate for optional detail, but should not hide information most
  users need. The guide should therefore expose the core workflow and leave advanced assumptions
  collapsed
  ([GOV.UK Details guidance](https://design-system.service.gov.uk/components/details/)).

## Product hypothesis

If Investor Sidecar shows one contextual next action while the user analyzes a real property,
then a first-time user will complete a defensible rental analysis and learn the rent-comp workflow
without facilitator help.

“Defensible” means the property has:

- a strategy;
- a nonzero working rent with a visible source;
- at least one captured rent comp or an explicit choice to proceed with manual rent;
- no input error preventing the analysis from calculating; and
- a result the user has been shown how to read.

The guide recommends three rent comps as a lightweight target, but one comp is enough to continue.
It must never imply that a particular count makes the estimate accurate.

## Experience principles

1. **Teach by doing real work.** Every demo action changes the user's actual saved property.
2. **One next action at a time.** Do not present a checklist of every feature or assumption.
3. **Never block the product.** The user can operate any control, take a different path, skip a
   step, or turn Demo mode off.
4. **Derive progress from product state.** A captured comp or resolved property-tax input should
   complete a step automatically; users should not have to tell the guide what they just did.
5. **Do not mutate financial inputs silently.** Demo mode may open a section or focus a control,
   but it must not select a strategy, enter a rent, choose a tax source, or accept a comp for the
   user.
6. **Explain evidence and consequence.** Copy should say what an action does to the analysis, not
   merely where a control is.
7. **Stay local and private.** Guidance state belongs in `chrome.storage.local`, consistent with
   the extension's current no-account/no-analytics promise.

## Proposed interface

### The top control

Keep Demo mode in the compact top-right utility row beside Appearance, Feedback, and Export:

```text
Export · Appearance · Feedback · Demo mode [ On ]
```

Although “slider” is the common visual description, this is semantically a two-state switch. Use
a native checkbox styled as a switch, with a persistent visible label. WAI's switch pattern
requires an accessible label and an exposed on/off state
([W3C switch pattern](https://www.w3.org/WAI/ARIA/apg/patterns/switch/)).

Keep the requested **Demo mode** name, but always pair it with “Walk through one real rental
analysis” the first time it is shown. “Demo mode” otherwise risks implying fake data or a sandbox.
If user testing confirms that expectation, rename the visible control to **Guided mode** while
keeping the internal feature name `demoGuide`.

The switch is:

- on for a clean install;
- never reset on an extension update;
- off only when the user turns it off or chooses **Finish demo**;
- resumable from the last valid step when turned back on; and
- available even after completion, where turning it on offers **Analyze another property**.

Turning guidance off only hides guidance. It must not delete a property, revert inputs, remove
comps, or silently end an active comp-capture session. The existing **Done** action continues to
own comp-session lifecycle.

### The guide card

Before a property is selected, show the compact guide directly below Global Parameters. Once a
property is selected, move the guide directly above that property's card so the instructions and
controls stay together while the user scrolls:

```text
6 of 8 · Build a rent opinion
Open Rent, then choose a site to find similar rentals.

[Open Rent]                                      [Skip]
```

Rules for the card:

- one title, one or two short explanatory sentences, one primary action, and at most one secondary
  action;
- inline in document flow, never a modal or overlay;
- collapsible to a one-line status after the user leaves the top of the panel;
- no carousel dots or Next button when the product can detect completion itself;
- only one highlighted product target at a time; and
- a calm informational treatment, not yellow warning styling.

Opening or advancing the guide may scroll its target into view after a direct user action. Do not
continuously steal scroll or focus as storage updates arrive.

### Target highlighting

The current step's actionable control gets a visible ring plus a small **Next step** label in the
normal layout. Examples are the injected **Analyze** button, the saved property's **Rent** row,
the preferred comp-source link, and an unresolved property-tax field.

The highlight is explanatory, not an interaction shield. All underlying UI stays operable. Avoid
coach-mark overlays: persistent overlays can obscure keyboard focus and create additional focus
management requirements
([WCAG focus not obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum)).

## The first-analysis journey

The v1 guided mission is a buy-and-hold analysis because it is the shortest complete path and
teaches the rent-comp feature directly. The guide does not change the user's strategy. If the
active property uses Fix and flip or BRRRR, it offers **Switch this house to Buy and hold** as a
normal explicit action or lets the user exit Demo mode. BRRRR and flip missions are follow-ons,
not branches to squeeze into the first release.

| Step | Guide behavior | Completion signal | Escape hatch |
| --- | --- | --- | --- |
| 1. Choose a listing site | Offer Redfin, Zillow, and Homes.com as equal choices and remember the user's selection. Each option opens directly to Chicago search results for the initial release. | The user opens one supported site. | Choose another site or turn Demo mode off. |
| 2. Analyze a property | On only the selected site, highlight the injected **Analyze** button on eligible listings. The guide is already running; adding a property is not a prerequisite for starting it. | The first newly added property becomes the subject automatically. If houses already exist, the user explicitly chooses one. | Reopen the selected site, choose another site, use a saved property, or turn Demo mode off. |
| 3. Complete listing details when needed | A property captured from a map/search card may have only basic data. Ask the user to open its listing page so Sidecar can enrich it in page context. | Supplemental listing details are present. | Continue normal browsing or turn Demo mode off. |
| 4. Confirm the plan | Bring the active property into view and identify its strategy. Explain that global assumptions are defaults and property sections are overrides. Do not walk every global field. | Active subject is Buy and hold and has a valid purchase price. | If another strategy is retained, explain that this mission is rental-specific. |
| 5. Replace assumptions | Warn that defaults are placeholders, not recommendations. Highlight **Purchase** and **Expenses** and ask the user to replace financing and operating assumptions with values they trust. | The user explicitly confirms the assumptions were reviewed. | Open either section again or turn Demo mode off. |
| 6. Build a rent opinion | Expand **Rent** from a user click. Label and style the Redfin, Zillow, and Homes.com buttons as the next action instead of expecting users to infer that the small links launch comp search. | At least one property-level rent comp exists. Recommend three and show `1 of 3`, but enable continuation after one. | **Use manual rent instead** records an explicit skip reason without entering a value. |
| 7. Set the working rent | Explain the existing source behavior: untouched rent follows the comp average; moving the slider or typing makes it manual. Show the average, range, and current source. | Rent is nonzero and its source is `comp-average` or `manual`. | **Keep this rent** acknowledges the current valid value. |
| 8. Complete and read the analysis | If calculation is blocked, open the exact section and highlight the unresolved input. Once valid, explain monthly cash flow, cap rate, and DSCR. | Analysis succeeds and the user chooses **I reviewed the result**. | Export this property to Excel, finish the demo, or analyze another. |

The step count should describe the mission, not every click. Capturing several comps, returning to
the panel, and expanding a section remain sub-actions within the eight steps.

### Rent-comp page state

Starting a comp search opens the chosen site, changes eligible listing buttons to purple, and adds
a concise page indicator. The matching subject property receives the same indigo outline in the
side panel, where its full address and assumptions are already visible:

```text
Looking for comps   [Done]
```

On the page:

- eligible buttons use the explicit label **Add rent comp**;
- a successful click becomes **Added**;
- an ineligible listing keeps the current reason available; the demo adds no generic “try again”
  message that hides whether price, address, or listing identity was missing;
- the banner's accessible name identifies the subject while keeping its visible text short;
- the subject card keeps its indigo outline until the session ends;
- on a for-sale page during rent-comp mode, the indicator expands into a red warning with an
  **Exit rent comp mode** action; and
- **Done** ends the logical comp session across participating source tabs, matching
  the current cross-site behavior.

For Multi-rent, the same step targets one named unit group at a time. The guide considers the
learning objective met after one group has a comp; it can then
offer **Repeat for the other units** without making that repetition part of the first mission.

### Completion

The completion card should be specific and brief:

```text
Your first analysis is ready
Rent: $1,850/mo · comp average from 3 rentals
Cash flow: $___/mo · Cap rate: __% · DSCR: __x

[Export to Excel] · [Finish demo] · [Analyze another]
```

**Finish demo** turns the switch off and preserves a `complete` status so updates do not restart
the mission. **Analyze another** lets the user select a new subject and repeats the same guide.
The completion state offers a single-property Excel export so the user can see and keep the final
result without exporting every saved property.

## Exact first-run copy

Copy should use investor language and action verbs already present in the product.

| State | Recommended copy |
| --- | --- |
| Empty panel, no site selected | **Choose a listing site** — Open Chicago listings and Sidecar will highlight **Analyze**. |
| Site selected | **Choose a property on [site]** — Pick a property, then click the highlighted **Analyze** button. |
| Basic map capture | **Complete the listing details** — Open [site] to complete it. |
| Existing houses, no subject | **Choose a property to analyze** — Follow the workflow without changing values automatically. |
| Assumptions | **Replace the placeholder assumptions** — Defaults are not recommendations. Review Purchase and Expenses, then enter values you trust. |
| Rent section closed | **Build a rent opinion** — Open Rent, then use the site buttons under Rent comps. |
| Comp search ready | **Find similar rentals** — Click a highlighted site below, then use its purple **Add rent comp** buttons. |
| One or more comps | **Check the working rent** — Editing the selected rent makes it manual. |
| Manual-rent path | **Add your expected rent** — Enter the monthly rent you would underwrite. |
| Calculation blocked | **One input is still missing** — Add a property-tax estimate under **Expenses** to calculate returns. |
| Ready | **Read the decision** — Review cash flow, cap rate, and DSCR. Use their tooltips if needed. |

Do not say “Click here,” “Next,” “Got it,” or “Explore.” Name the action and the outcome.

## State and persistence

Store a small versioned guide object separately from financial settings:

```ts
interface DemoGuideState {
  schemaVersion: 3;
  enabled: boolean;
  status: 'not-started' | 'in-progress' | 'complete';
  entrySource: 'redfin' | 'zillow' | 'homes' | null;
  activeSubjectKey: string | null;
  completedStepIds: string[];
  manualRentPathChosen: boolean;
  reviewedResult: boolean;
  startedAt: number | null;
  completedAt: number | null;
}
```

Use `houseKey` for the active subject, as the comp session already does. Do not copy house data,
rent values, or comp records into guide state.

Most progression should be derived from domain state:

- property presence and strategy from `storedHouses`;
- rent-comps count from the active house's deduplicated `comps`;
- working-rent source from `rentValueSource`;
- missing mode requirement from `missingRequirement`;
- calculation validity from the existing mode analyzer; and
- active page context from `compSession`.

`completedStepIds` is only for explicit acknowledgements and paths that cannot be reconstructed,
such as choosing to proceed with manual rent or confirming the result was reviewed. If a required
input later becomes invalid, the guide may surface that issue again without erasing historical
completion.

### Install and update behavior

Use `runtime.onInstalled`'s reason to distinguish a clean install from an update. Chrome documents
that unpacked reloads and normal extension upgrades also fire this event with the update reason
([runtime lifecycle](https://developer.chrome.com/docs/extensions/reference/api/runtime/)).

- `install`: initialize `demoGuide.enabled = true` if the key does not exist.
- `update`: never overwrite an existing preference. For an older install with no guide key,
  initialize it disabled and show a one-time, non-blocking **New: guided first analysis** prompt.
- panel load: migrate/validate the object, but do not treat a missing key as permission to restart
  a completed guide.

Persist in `chrome.storage.local`, which is accessible across extension contexts and survives
ordinary browser-history clearing
([Chrome storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)).

The panel remains the presentation owner. The service worker remains the sole writer for stored
houses and comp sessions. The guide can listen to the same storage/message updates rather than
introducing another write path for financial data.

## Accessibility and responsive behavior

- Implement the top control as a labeled checkbox/switch. Its accessible name is **Demo mode**,
  state is conveyed programmatically, and Space toggles it.
- Announce step changes through one polite live region. Do not announce every comp-marker or
  slider update.
- Moving to a new step must not automatically move keyboard focus unless the user activated the
  guide's primary action. When it does move, focus the actual target control.
- Target rings supplement text; color alone never indicates the next action.
- At 320 px, the switch row and guide actions may stack. No horizontal scrolling, fixed-width
  coach mark, or screen-covering backdrop.
- At large text, show the progress label above the action instead of truncating it.
- Respect reduced-motion preferences for scrolling and highlight pulses.
- Keep the guide in the normal reading and tab order immediately before the interface it
  describes.

## Measurement without breaking the privacy promise

The current product explicitly says it has no analytics. Do not quietly add a remote event
pipeline to measure onboarding.

Use two evidence sources:

1. **Moderated usability sessions.** Give participants the outcome-based task “Decide whether
   this property works as a long-term rental.” Do not mention comps or describe the interface.
   Observe whether the guide closes the discovery gaps.
2. **Optional local diagnostic trace for studies.** When a participant explicitly consents, keep
   timestamps for guide steps locally and let the facilitator export them. No addresses, URLs,
   prices, rents, or comp details belong in the trace.

The HEART framework is useful for mapping the product goal to signals rather than collecting
events indiscriminately
([Google HEART paper](https://research.google/pubs/measuring-the-user-experience-on-a-large-scale-user-centered-metrics-for-web-applications/)).

Initial usability targets (product goals, not claims about the current baseline):

- at least 4 of 5 fresh participants complete a valid first analysis without facilitator help;
- at least 4 of 5 capture one rent comp and correctly identify which property received it;
- median time from saving the property to the first captured comp is under 4 minutes;
- no participant mistakes a comp listing for a new subject property;
- after finishing, at least 4 of 5 can explain that manual rent overrides the comp average; and
- the second property analysis is completed with fewer guide interactions than the first.

Run a first round with five fresh users, fix observed blockers, then repeat with five new users.
Also ask “What did you expect Demo mode to do?” before use; that answer decides whether the label
needs to become **Guided mode**.

## MVP scope

### Build now

- top-of-panel Demo mode switch and install-safe persistence;
- replacement empty state with an actual first action;
- single inline guide card and progress model;
- active-subject selection;
- Buy-and-hold mission, including the manual-rent escape path;
- targeted expansion/highlight for Rent and unresolved analysis inputs;
- demo-aware wording and comp count in the existing page banner;
- assumption review, completion, single-property export, finish, resume, and analyze-another states;
- keyboard, screen-reader, 320 px, 440 px, light, dark, and large-text verification; and
- state-machine and cross-context tests.

### Defer

- a full Fix and flip guide;
- a full BRRRR guide;
- guided editing of every global parameter;
- seeded or synthetic demo properties;
- video, animation, avatars, or a welcome carousel;
- remote analytics;
- a generalized tour-authoring framework; and
- map pins, sorting, and card-metric customization in the first mission.

## Implementation seams in this repository

This is a medium feature, but it can remain additive if it uses the seams that already exist.

| Area | Proposed responsibility |
| --- | --- |
| `src/App.tsx` | Load/migrate guide state; render the switch, guide card, and meaningful empty state; select the active subject; pass target hints into the active card. `Title` should no longer own the entire top utility area by itself. |
| New `src/demo-guide.ts` | Pure state migration, derived-step selection, progress labels, and completion predicates. Keep financial calculation out of this module. |
| New `src/DemoGuide.tsx` | Accessible switch, inline card, and step copy. This should be testable without Chrome APIs. |
| `src/card/HouseCard.tsx` | Accept an optional guide target; expose/open the relevant section only after a guide action; report or focus stable target IDs. |
| `src/card/RentSection.tsx` and `CompControls.tsx` | Add stable target hooks and demo-specific supporting copy without changing comp or rent resolution rules. |
| `public/scripts/background.js` | Initialize guide state only on a true clean install; relay guide/comp progress if needed. Continue to own house and comp writes. |
| `public/scripts/content.js` | Read the guide state, extend the existing comp banner, label eligible buttons explicitly, and highlight **Analyze** only on the selected site during Step 2. |
| `public/scripts/comp-session.js` | No new guide state. At most, expose a pure count/label helper if banner logic would otherwise duplicate it. |

Avoid placing guide progression inside click handlers alone. Storage can change in another tab or
while the panel is closed; progress must reconcile from current state when either context wakes.

## Test plan

### Pure behavior

- missing, old, malformed, and complete guide states migrate safely;
- clean install defaults on; update never re-enables an explicit off preference;
- derived steps advance from saved-house, comp, rent-source, and analysis state;
- a comp for another house or another unit group does not advance the active subject;
- manual-rent path requires a real nonzero rent;
- removing the active subject returns to subject selection without corrupting completion history;
- `complete` never resets during a routine extension update; and
- turning guidance off changes no house, local parameter, comp, undo, or comp-session data.

### Panel behavior

- switch has the correct accessible name/state and works by keyboard;
- only one guide target is marked at a time;
- guide actions open and focus the correct active card/section;
- non-guide controls remain usable;
- light/dark, compact/standard/large, and 320/440 px layouts do not overflow; and
- live announcements occur once per step, not on every render.

### Page and session behavior

- Step 1 identifies the injected Analyze action on all three sites;
- rent-comp banners expose the correct subject in their accessible name;
- the matching side-panel property stays outlined across Redfin, Zillow, and Homes.com tabs;
- **Done** ends the entire logical session;
- ending Demo mode does not end or alter an active comp session; and
- ordinary Analyze and comp flows are unchanged when Demo mode is off.

### Moderated QA

Test from a clean packed install, not only the panel harness. The journey crosses the privacy
disclosure, side panel, service worker, listing page, comp results, and storage updates; a panel-
only test cannot validate it.

## Rollout

1. Ship behind the persisted switch, with new installs on and upgrades off unless the user opts in.
2. Run the first five moderated sessions before broad store promotion.
3. Fix workflow blockers and copy misunderstandings; do not add more steps to compensate for a
   confusing underlying control.
4. Run five fresh validation sessions.
5. Promote the mode in store screenshots/copy only after the completion targets are met.
6. Use the observed failure points to decide whether the next mission should be BRRRR, Fix and
   flip, or multi-rent—not feature breadth alone.

## Acceptance criteria

The feature is ready when:

- a clean install presents Demo mode on after the existing privacy consent;
- an extension update does not switch guidance on for an established user or overwrite any saved
  preference;
- a new user can discover where **Analyze** lives without leaving the product to read docs;
- the guide takes one real property through rent-comp capture and a valid rental calculation;
- the page always makes the current comp subject and progress visible;
- manual rent, comp-average rent, and unresolved assumptions are explained at the moment they
  matter;
- the user can exit or resume without any financial-data side effect;
- the normal workflow is identical when Demo mode is off;
- automated tests cover state migration, derivation, storage isolation, and cross-tab comp counts;
  and
- two rounds of fresh-user testing meet or materially improve toward the stated usability targets.

## Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| “Demo” is interpreted as fake/sample data. | Pair the label with “one real rental analysis,” test comprehension, and be ready to rename it Guided mode. |
| The guide becomes another dense block at side-panel width. | One inline action at a time, short copy, no overlay, and mandatory 320 px/large-text QA. |
| Auto-expansion feels like the interface is fighting the user. | Expand/scroll only from a direct guide action, never from background reconciliation. |
| Guide state drifts from house or comp state. | Derive progress on wake from the worker-owned domain data; keep stored guide state minimal. |
| Existing users are interrupted after an update. | Initialize on only for `install`, never `update`; preserve explicit preferences. |
| Users assume three comps guarantee accuracy. | Call three a suggested target, allow one, and never label the estimate verified or accurate. |
| Demo mode accidentally changes underwriting. | No silent mutations; test that toggling or advancing guidance leaves domain state unchanged. |
| Measurement contradicts the privacy promise. | Moderated observation and consented local traces only; no remote events in the MVP. |

## Recommended product decision

Proceed with this design as an onboarding layer over the real buy-and-hold workflow. Keep the
requested **Demo mode** label for the first usability round, but treat the label as a testable
hypothesis. The essential design choice is not the name or switch styling; it is guiding a real
analysis contextually while the user works, rather than presenting a tour of controls before the
user has a property to analyze.
