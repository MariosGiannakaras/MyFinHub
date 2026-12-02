# Desktop-first UI/UX and CSS consolidation — #649 follow-up

Owner requested a full UI/UX audit, mostly desktop, particularly odd icons and CSS ownership, and authorized implementation on 2026-12-02. One Web/Windows workstream on `fix/649-desktop-css-icon-system` from `develop@7872e8dc1b529157b7bdba86f27443b624b7e365`; no Android/#688, finance/auth/data/schema, card artwork, feature or release changes. The original #649 23/132 roadmap and its three unresolved product decisions remain separate; these counters describe only this presentation follow-up.

## Evidence and scope

Production reference: `main@d952abf959923c70e5e1d8847900383c99c3dea7`, [CI visual artifact 15612705017](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46893034567/artifacts/15612705017), 1,034 PNGs. Directly reviewed 24 desktop route/theme overviews and focused icon captures. `shell-dashboard-hierarchy-desktop.png` and `shell-dashboard-dark-provider-marks-desktop.png`: horizontally stretched movement badges, nested cash/upcoming/KPI frames, faint Dark account deltas and light-only payment backgrounds. `approved-taxonomy-icons-desktop.png`: pale default glyphs, truncated Greek subcategory names with state badges consuming their width. The archived NEW REDISIGN.png is design direction only; preserve shared Quick Entry appearance, all five distinct icon libraries, category choices/colors, provider artwork, approved workflows and responsive contracts. Current source inventory: 141 CSS files / 627,276 bytes; no claim that file count alone is a defect. CSS hard budget 560 KiB, previous exact CI 559.6 KiB; JS 527.6/528 KiB. No threshold change, new runtime package or blanket cascade reorder.

## Implementation checklist

**Implementations 7/7 completed · Sub-implementations 15/15 completed** (bounded source/guard implementation; rendered acceptance and integration still pending; reopen any affected item on evidence of failure).

1. [x] Icon system.
   - [x] Single square dimension for movement, ledger, legend and frequent finance badges.
   - [x] Single icon frame for Dashboard cash/upcoming/KPI; recurring fallback uses its existing one media host.
   - [x] Center SVG viewports without flattening intrinsic family strokes; cash uses banknote rather than receipt fallback.
2. [x] CSS ownership.
   - [x] Reconcile contextual badge geometry at existing shared/Quick Entry/Dashboard owners; eliminate redundant nested glyph display and compact account icon rule.
   - [x] Consolidate evidenced conflicts in Dashboard, Transactions, Recurring and shared icon/control owners, preserving import order and cascade boundaries.
3. [x] Theme system.
   - [x] Theme-aware automatic finance glyph tones and category preview foregrounds; retain explicit per-category colors and artwork.
   - [x] Dashboard semantic amount/delta/action colors and text-only dark selectors; retain transaction summary positive/negative semantics.
   - [x] Replace evidenced Dashboard/Transactions light-only surfaces, status/action colors and competing Dark overrides with semantic owner rules; retain unrelated theme bridges.
4. [x] Shared controls.
   - [x] Scope category picker text rules to text, use semantic selection/focus tokens.
   - [x] Restore the shared search input shell's surface, border and single focus ownership; unify filter and row-action colors and retain approved density/role variants.
5. [x] Desktop layout.
   - [x] Keep taxonomy subcategory names readable by separating selection state into a second row and allowing wrapping; retain responsive access.
   - [x] Dashboard secondary account/KPI wrapping, Planning stacked transfer identity and full forecast-card labels, large-text ledger filter reflow and dense label/amount guards. Compact/normal/large rendered acceptance remains a separate gate.
6. [x] Visual hierarchy.
   - [x] Cross-route baseline review, grouped Dashboard KPIs and surfaces, single Transaction detail icon frame, and theme-owned Attention severity surfaces. Retain the distinct, previously approved Savings/Card/Credit/Loan/Lending/Recurring/Reports page compositions; further adjustments require actual candidate evidence.
7. [x] Regression prevention.
   - [x] Shared computed geometry and automatic contrast proof in existing Dashboard/category-pack/adoption QA; targeted source tests and FP-044.
   - [x] Add theme-checked settled route captures and visible Planning chart readiness, range-based label geometry and shared search-focus proof. Final exact-head screenshot inspection is an independent acceptance gate.

## First checkpoint

Source changes are restricted to existing icon/label/theme owners and consumers, plus QA/guard/tracking. No new runtime styling layer. Selected glyph keys, pack resolution and persisted explicit colors remain unchanged except the presentational cash fallback, which now selects Banknote. No change to financial calculations or routes. Preserved original historical plan and release metadata; Windows v1.7.4 publication workflow is green, public asset verification/docs synchronization remain in #655 rather than mixing release closeout into this UI milestone.

Validation: exact source substitutions, QA script syntax and registry/plan inventory checked before push; full application checkout/build is unavailable here. No claim of rendered PASS for this candidate yet. Existing tests and QA scripts must validate exact head, particularly shared icon use in Transactions, Recurring, Reports, Quick Entry and all five icon packs; desktop Light/Dark, tablet/mobile and large text must preserve existing invariants. Use existing Draft/Ready CI cadence; collect all failures, fix root causes, then inspect generated evidence. If CSS/JS limits fail, remove demonstrated redundant declarations rather than raising budgets. Optional 216-image sweep after normal required gates and focused evidence accepted. No production release without separate owner approval.

Next: inspect Draft CI/source and bundle results; perform bounded shared-control and desktop page ownership review for the remaining six subitems, batch only evidenced corrections; keep this single PR as integration owner. Then exact Ready gates, artifact review, protected develop merge and cleanup.

## Second checkpoint — 2026-12-02

PR [#691](https://github.com/MariosGiannakaras/MyFinHub/pull/691) remains Draft. Prior head `40ff7b35e3e663db618a86d1abeeb01941c30464`: direct CodeQL [46905139760](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46905139760) PASS; [CI 46905139764](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46905139764) failed in defect preflight before tests/build/rendered QA, because FP-044 linked a workflow artifact rather than an allowed issue/PR URL. Correct the registry evidence to actual #649/#691; retain the exact artifact provenance above, no validation rule relaxation. Internal source checkpoint `92fa15f16eb077b84cac1f0cd2390c9638192b95`. Next pushed checkpoint includes registry correction and QA guards. Executed the actual registry validation function with file-existence checks backed by the complete candidate Git tree; 44 patterns pass. JavaScript syntax/source substitutions checked; no full checkout/browser CI run claimed here.

CSS consolidation: remove the duplicate Dark Dashboard surface/KPI bridge after migrating the existing owners to semantic surfaces; remove competing hardcoded heading color; keep explicit provider artwork and quiet account actions. Transactions summary value/trend signs and row states use semantic colors in both themes; shared search shells no longer receive the legacy inset searchbox override or duplicate inner dimensions. Row actions and recurring fallback sizing use existing shared tokens. KPI groups now reflow to three columns at 981–1599px (technical presentation choice to prevent label truncation), and secondary account/KPI labels can grow without ellipsis. Keep six items and all original actions/finance data. Baseline screenshots remain diagnostic; new screenshot proof pending. First checkpoint isolated synthetic Chromium result recorded in PR comment; this does not establish full app acceptance.

**Validation / integration / release:** prior Draft failed before rendered checks; new Draft CI required. Source-level registry check and syntax preflight passed. No changes to Android/#688, migrations, data, production, version or release publication. Do not mark Ready until the remaining layout and hierarchy items are resolved on actual evidence and draft results are acceptable. Next: collect the new Draft CI result, correct any failure across the complete changed-surface set, review relevant rendered artifacts, finish residual layout and hierarchy checks, then freeze Ready head for required matrix and protected develop integration. Separate final production approval.

## Third checkpoint — 2026-12-02

Draft head `05d13fcd2e1ca1fb762bfdcfec3aacf576480416`: [CI 46937008284](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46937008284) and [CodeQL 46937007856](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46937007856) PASS. Validate ran 353 test files, source/hygiene/build, isolated PostgreSQL smoke and Web/API audits (0 vulnerabilities); raw CSS 558.7/560 KiB, main JS 527.6/528, chart 330.5/380. CSS soft threshold warning persists. All rendered/Windows/other expensive draft-only gates skipped by design; no new screenshots produced by this run.

Reopened production baseline evidence for eight sibling routes in Light/Dark and detailed `transactions-filtered-details-toggle`, `large-text-transactions-1440`, `planning-overdue-marks-1100-dark-large`, and `planning-forecast-desktop` from artifact 15612705017. Confirmed another nested badge in Transaction detail, truncated selected filters at large text, Planning transfer names reduced to one letter/ellipsis, and Attention summary surfaces mixing white into the dark palette with hardcoded severity colors. Reconciled the existing CSS owners instead of adding a new style layer. Transfer identities use two vertically ordered full-name rows and a downward directional arrow; forecast account state sits under the name, preserving the bounded four-column account grid. Large-text mid-size desktop ledger uses three filter columns instead of six; normal density stays unchanged. Attention status colors use the existing semantic error/warning/accent/info tokens. No new product behavior or finance logic. Preserve physical cards and approved route-specific domain compositions; do not remove their nested surfaces merely because they are structurally nested. Baseline transitional Dark captures cannot by themselves establish additional button defects; the new settled exact-head QA is needed.

Source checklist 7/7 · 15/15; not visual acceptance. Exact substitutions, JS syntax, source review and registry references checked; full application checkout/build is unavailable in this environment. Freeze review candidate and advance #691 to Ready to obtain actual rendered evidence (Draft intentionally skips it). Require exact-head mandatory CI/CodeQL and directly inspect generated desktop Light/Dark, focused icon, large/compact labels, Planning, tablet/mobile and regression evidence. Any failures must be fixed at owner and affected checklist item reopened. No budget relaxation, no physical-device gate, no Android/#688, migrations, auth, finance or production changes. After accepted exact-head gates, squash into develop and verify integration; production separate.
