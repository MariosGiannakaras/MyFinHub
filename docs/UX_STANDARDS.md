# MyFinHub UI/UX standards

The interface uses a **flat, restrained premium-fintech surface system**. Hierarchy comes from typography, spacing, borders and selective elevation rather than embossed neumorphism.

- Strong text/control contrast and visible boundaries.
- Minimum practical hit areas above WCAG 2.2's 24×24 CSS-pixel baseline.
- Explicit enabled, hover, focus, pressed, selected, disabled, saving, error, and conflict states.
- Motion communicates hierarchy/state change; it is not decorative noise.
- `prefers-reduced-motion` disables non-essential animation, including live amount interpolation. When a displayed total changes during interpolation, retarget from its last committed displayed sample; never replay an interrupted target. Privacy reveal, reduced motion and nonpositive/invalid durations show the exact current value immediately. Historical financial rows remain static.
- Status feedback appears near the relevant task (save state, review confidence, split balance, reconciliation delta).
- Dense finance data uses lists/tables/charts rather than turning every datum into a card.
- Elevation is restrained and directional; shadows never replace semantic borders or focus rings.
- Product JSX uses semantic `surface-*`/`Surface` primitives; legacy `neo-*` classes are not part of the active design system.


## App-wide shared design standard

MyFinHub uses a **shared-first design system**. The default visual language is not owned by individual pages.

- **Same role, same contract:** default fields/input shells, selectors, date controls, money controls, buttons, dialogs, surfaces, badges, tabs, alerts and analogous controls use the same shared primitive/token/variant contract wherever their user-facing role is the same.
- **Owner-approved baseline:** the visual language established through the approved Quick Entry/reference reconciliation is the application-wide baseline for shared controls and surfaces. This means consistent semantic background/border ownership, radius family, typography, focus treatment, invalid/disabled/autofill states, Light/Dark behavior and responsive/touch behavior. Quick Entry-specific composition such as its modal layout or floating-label choreography may remain contextual; the underlying control boxes do not become a separate design system.
- **Shared variants before local CSS:** a recurring contextual need such as compact density, destructive tone, read-only presentation or specialized financial input should become an explicit shared variant when it has more than one credible consumer. Do not reproduce the default control appearance in page-local CSS.
- **Layout may differ; branding should not drift:** Login/MFA, Settings, finance editors and Quick Entry can have different information architecture and composition while still using the same branded primitives.
- **Exceptions are deliberate:** a one-off local visual/interaction exception is allowed only when a real domain, accessibility, security, responsive or interaction requirement makes the shared contract unsuitable and a reusable variant would be misleading.
- **Conflict rule:** when an exception would conflict with another accepted product or visual contract and the choice cannot be made without changing owner intent, the implementation stops and asks the owner which contract should win. Technical conflicts that can preserve both contracts are reconciled without creating a new exception.
- **Shared-owner acceptance:** when a shared primitive/token changes, validate representative consumers rather than only the originating screen. At minimum cover the materially affected Light/Dark, desktop/mobile, focus/error/disabled and relevant density/variant states.


## Desktop and ultrawide design direction

Desktop-first (#738, 2026-12-17): optimize the Windows/shared desktop Web workspace for task hierarchy, scanability, information grouping and useful density. Prefer compact content-sized sections, aligned numeric/label columns, grouped context and existing shared density variants; reserve separate surfaces for genuine functional distinctions. Do not equate higher density with smaller type, smaller interaction targets, indiscriminate full-width stretching or hidden financial context. Diagnose ordinary windowed desktop widths (including 1280/1440), rail states and zoom/available content width; the owner-selected full design audit targets remain 2560×1080 and 3840×2160. Tablet/mobile Web remains a compatibility and regression surface; native Android is excluded.

Owner clarification (2026-12-15): review the complete application against current design standards, not only isolated visual errors. Substantial layout/style changes are allowed where evidence shows they improve hierarchy, consistency or usability. Preserve accepted finance/interaction semantics, brand, card artwork, privacy and security. Do not equate modernization with a new theme, extra decoration, arbitrary enlargement or a framework migration.

- Use one coherent desktop shell, shared design tokens/primitives, consistent typography, spacing, density, action hierarchy and semantic states. Both color themes retain identical structure and behavior.
- Adapt layout to available **CSS viewport width and height**, not monitor identity or physical resolution. Owner-selected design audit targets only: **2560×1080 (ultrawide, approximately 21:9)** and **3840×2160 (4K UHD, 16:9)**. Inspect every route and relevant component/state at both target CSS viewport sizes. Physical display resolution and CSS viewport may differ with OS/browser scaling and window chrome. Keep existing automated windowed/responsive, density and large-text safety regressions unchanged; they are not additional design-audit targets. Do not add a separate 3440×1440 or 5120×1440 design review.
- Use extra width for useful content: ledger and comparison tables, appropriate chart grids, list-detail or supporting panes. Keep detail rails, card art, controls and focused forms bounded and proximate; avoid full-width text, overlong scanning paths, disconnected actions and unused gaps between related regions. A focused workspace may deliberately be centered; do not impose one arbitrary maximum width or full-bleed policy on every page.
- Focused wide workspaces use the shared `page-stack--focused` composition variant to align the heading/actions and bounded reading region, currently Recurring, Lending, Loans and Attention, plus sparse Cards (zero/one bank). At one bank, the compact gallery and existing account-activity panel sit side by side; a multi-bank gallery retains its scrolling workspace. Planning keeps the full-width forecast and schedule, with the account comparison panel on a bounded reading measure. Keep the shell and wide ledger/multi-bank gallery layouts independent. Review route-level heading alignment, content axis, information density, task grouping, keyboard/interaction states, charts and dialogs before deciding which accepted compositions need substantial change. Prefer shared changes where possible; preserve layout exceptions justified by domain usage. Measure geometry once and check theme contrast/parity, then inspect actual settled renders. No mobile/tablet redesign in this desktop audit; retain existing regression gates.

Design references: [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [Fluent 2 layout](https://fluent2.microsoft.design/layout), [Windows responsive design techniques](https://learn.microsoft.com/en-us/windows/apps/design/layout/responsive-design), [Material adaptive canonical layouts](https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts) (layout principles only, no Android implementation).

## Preventive UI acceptance contract

For every user-visible change, implementation begins from the credible failure modes of the affected surface rather than from the happy-path screenshot alone.

- **Geometry invariants:** no unintended horizontal page overflow; no clipped or overlapping text/actions; dialogs, popovers and menus remain inside the usable viewport; controls do not cover financial values or primary actions.
- **Responsive invariants:** shared behavior is verified at the breakpoint classes materially affected by the change. A desktop fix must not silently collapse tablet/mobile composition, and a mobile adaptation must not become a shrunken desktop table.
- **Theme invariants:** Light and Dark use one shared component tree, geometry, typography, spacing and interaction contract; theme selection changes semantic paint tokens (foreground/background, border color, shadow, contrast, and appropriate artwork), not layout. Establish desktop geometry once for identical content/state, then verify theme parity and theme-specific contrast without duplicating manual geometry review. Retain all materially relevant automated regression gates. Semantic foreground/background/border/status colors come from shared theme ownership where possible and remain legible in both Light and Dark themes. Media/logo assets must not receive synthetic halos or surfaces unless the component contract explicitly requires them.
- **Data-state invariants:** populated, empty, loading, error and conflict states that exist for the surface remain deliberate and understandable. Empty states must not look like failed rendering.
- **Content-stress invariants:** layouts that display owner-provided names, descriptions, account identifiers, dates or monetary values must tolerate representative long Greek text, large values and dense rows without relying on one fixture's short content.
- **Interaction/accessibility invariants:** keyboard focus, semantic names/states, target sizing, disabled behavior and reduced-motion behavior remain intact across responsive/theme variants.
- **Shared-owner rule:** when the same defect can occur in multiple consumers because they share a primitive, token, selector or data contract, fix and regression-test the shared owner instead of applying parallel page-specific styling.
- **Rendered acceptance:** containment is necessary but not sufficient. Direct evidence must also show correct finance/product hierarchy, readable information density, coherent state communication and alignment with accepted owner intent.

Use the smallest state matrix that covers the credible blast radius of the change; do not generate every permutation when structural equivalence is already proven by a shared primitive/regression guard.

Primary references used during redesign:
- W3C WCAG 2.2: contrast, non-text contrast, target size, focus visibility.
- Material Design 3: consistent interaction states and state layers.
- Apple Human Interface Guidelines: purposeful motion, feedback, reduced motion.

### Wide analytical workspaces

Use available desktop width for genuinely simultaneous, related analysis rather than stretching one table or chart indefinitely. Planning retains the stacked forecast/schedule and bounded account comparison at 2560×1080; at 3840×2160 use adjacent forecast/schedule and account-comparison panes with the disclosure note below both. Reports pairs financial position and expense analysis at both targets in a bounded 2240px workspace; budgets and other analysis retain the full workspace width. Loading uses the same horizontal composition. These are candidate contracts pending rendered acceptance; preserve finance semantics, DOM interaction order, existing smaller-viewport safety regressions and theme parity.
