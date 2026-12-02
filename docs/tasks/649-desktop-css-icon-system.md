# Desktop-first UI/UX and CSS consolidation — #649 follow-up

Owner requested a full UI/UX audit, mostly desktop, particularly odd icons and CSS ownership, and authorized implementation on 2026-12-02. One Web/Windows workstream on `fix/649-desktop-css-icon-system` from `develop@7872e8dc1b529157b7bdba86f27443b624b7e365`; no Android/#688, finance/auth/data/schema, card artwork, feature or release changes. The original #649 23/132 roadmap and its three unresolved product decisions remain separate; these counters describe only this presentation follow-up.

## Evidence and scope

Production reference: `main@d952abf959923c70e5e1d8847900383c99c3dea7`, [CI visual artifact 15612705017](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46893034567/artifacts/15612705017), 1,034 PNGs. Directly reviewed 24 desktop route/theme overviews and focused icon captures. `shell-dashboard-hierarchy-desktop.png` and `shell-dashboard-dark-provider-marks-desktop.png`: horizontally stretched movement badges, nested cash/upcoming/KPI frames, faint Dark account deltas and light-only payment backgrounds. `approved-taxonomy-icons-desktop.png`: pale default glyphs, truncated Greek subcategory names with state badges consuming their width. The archived NEW REDISIGN.png is design direction only; preserve shared Quick Entry appearance, all five distinct icon libraries, category choices/colors, provider artwork, approved workflows and responsive contracts. Current source inventory: 141 CSS files / 627,276 bytes; no claim that file count alone is a defect. CSS hard budget 560 KiB, previous exact CI 559.6 KiB; JS 527.6/528 KiB. No threshold change, new runtime package or blanket cascade reorder.

## Implementation checklist

**Implementations 1/7 completed · Sub-implementations 9/15 completed** (source/guard status; rendered acceptance and integration separate).

1. [x] Icon system.
   - [x] Single square dimension for movement, ledger, legend and frequent finance badges.
   - [x] Single icon frame for Dashboard cash/upcoming/KPI; recurring fallback uses its existing one media host.
   - [x] Center SVG viewports without flattening intrinsic family strokes; cash uses banknote rather than receipt fallback.
2. [ ] CSS ownership.
   - [x] Reconcile contextual badge geometry at existing shared/Quick Entry/Dashboard owners; eliminate redundant nested glyph display and compact account icon rule.
   - [ ] Inspect and consolidate further source-proven conflicting shared control and page selectors, preserving import order and cascade boundaries.
3. [ ] Theme system.
   - [x] Theme-aware automatic finance glyph tones and category preview foregrounds; retain explicit per-category colors and artwork.
   - [x] Dashboard semantic amount/delta/action colors and text-only dark selectors; retain transaction summary positive/negative semantics.
   - [ ] Review remaining desktop Light/Dark surface, status and control inconsistencies using computed owners.
4. [ ] Shared controls.
   - [x] Scope category picker text rules to text, use semantic selection/focus tokens.
   - [ ] Reconcile same-role desktop buttons, inputs, filters, menus and dialogs where evidence establishes divergence.
5. [ ] Desktop layout.
   - [x] Keep taxonomy subcategory names readable by separating selection state into a second row and allowing wrapping; retain responsive access.
   - [ ] Audit remaining clipped account/ledger/Planning labels and dense value/action layout at normal, compact and large text.
6. [ ] Visual hierarchy.
   - [ ] Consolidate proven redundant generic surface wrappers/density conflicts across routes while preserving approved page composition and physical cards.
7. [ ] Regression prevention.
   - [x] Shared computed geometry and automatic contrast proof in existing Dashboard/category-pack/adoption QA; targeted source tests and FP-044.
   - [ ] Reconcile remaining screenshot theme/settled-paint evidence gaps and review final exact-head desktop-first matrix.

## First checkpoint

Source changes are restricted to existing icon/label/theme owners and consumers, plus QA/guard/tracking. No new runtime styling layer. Selected glyph keys, pack resolution and persisted explicit colors remain unchanged except the presentational cash fallback, which now selects Banknote. No change to financial calculations or routes. Preserved original historical plan and release metadata; Windows v1.7.4 publication workflow is green, public asset verification/docs synchronization remain in #655 rather than mixing release closeout into this UI milestone.

Validation: exact source substitutions, QA script syntax and registry/plan inventory checked before push; full application checkout/build is unavailable here. No claim of rendered PASS for this candidate yet. Existing tests and QA scripts must validate exact head, particularly shared icon use in Transactions, Recurring, Reports, Quick Entry and all five icon packs; desktop Light/Dark, tablet/mobile and large text must preserve existing invariants. Use existing Draft/Ready CI cadence; collect all failures, fix root causes, then inspect generated evidence. If CSS/JS limits fail, remove demonstrated redundant declarations rather than raising budgets. Optional 216-image sweep after normal required gates and focused evidence accepted. No production release without separate owner approval.

Next: inspect Draft CI/source and bundle results; perform bounded shared-control and desktop page ownership review for the remaining six subitems, batch only evidenced corrections; keep this single PR as integration owner. Then exact Ready gates, artifact review, protected develop merge and cleanup.
