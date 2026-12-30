# MyFinHub UI/UX system audit — post-v1.3.0

## Scope and method

This audit covers the canonical routed product surfaces, authentication, dialogs/owned controls, desktop/tablet/mobile screenshots, and the source-level implementation of shared primitives and style layers.

The v1.3.0 information architecture and finance semantics are retained. The visual direction changes: the application should no longer depend on heavy neumorphic elevation to communicate grouping.

## Executive findings

1. **The information architecture is stronger than the visual system.** Dashboard, Transactions, Credit, Planning, Attention and Settings generally expose the right information, but too many nested rounded surfaces compete for hierarchy.
2. **The former neumorphic foundation was a root cause.** The implementation has now migrated `Surface`, dialogs, owned popovers and routed pages to semantic `surface-raised`, `surface-flat` and `surface-inset` primitives.
3. **Shared primitives exist but adoption is incomplete.** The 12 routed pages contain **65 raw `<button>` elements** even though `Button`/`IconButton` exist. `Surface` is used directly by only one routed page while most pages create their own panel/card shells.
4. **Geometry is not single-sourced.** Radius, shadow, border, control height and local surface values are repeated across page-specific CSS layers.
5. **Visual hierarchy relies too much on shadow/radius and too little on typography, spacing, borders and section structure.** This is most visible on Dashboard, Savings, Cards, Credit and mobile.
6. **Global navigation was route-conditioned.** Dashboard-specific CSS changed sidebar width, branding/logo treatment, nav typography, quick-entry/search placement, topbar actions and period controls only on the Dashboard route. Global AppShell chrome is now required to remain route-invariant; pages may style only their workspace content.
7. **Auth is too low-contrast.** Login/MFA controls visually sink into the canvas; focus is stronger than the resting control state.
8. **Mobile uses the correct navigation model but inherits too many desktop cards.** The result is long vertical stacks, excessive surface nesting and inconsistent density.

## Target direction

Use a cleaner premium-fintech system inspired by the useful qualities of the archived `NEW REDISIGN.png` reference without treating it as a literal layout contract:

- flat or lightly elevated surfaces;
- one restrained elevation scale, never bilateral light/dark embossing;
- thin semantic borders;
- fewer nested cards;
- typography and spacing as the primary hierarchy;
- consistent control heights and radii;
- one page-header contract;
- one metric-card family;
- one section/panel surface family;
- one action-button family;
- one form-control family;
- specialized financial objects (for example the visual payment card) may remain bespoke when their semantics justify it.

## Canonical primitives

### Action primitives

- `Button`: primary, secondary, danger, ghost.
- `IconButton`: icon-only actions with mandatory accessible name.
- Raw buttons are reserved for **semantic composite controls** such as listbox options, calendar grid cells, navigation items, segmented/radio-like choices and domain objects whose entire row/card is interactive.

### Surface primitives

- `Surface raised`: primary section/panel.
- `Surface flat`: low-emphasis grouped content.
- `Surface inset`: embedded state/preview area; visually uses border + tonal background rather than an embossed inset shadow.
- Legacy `neo-*` selectors have been removed from the active source; semantic `surface-*` primitives are the only generic surface vocabulary.

### Form primitives

- `AppTextInput`, `AppSelectInput`, `AppDateInput`, `AppTextarea`, `MoneyInput`.
- Page CSS may control layout, not redefine the basic field chrome.

## Page-by-page audit

| Surface | Current strengths | Main inconsistencies / target |
| --- | --- | --- |
| Dashboard | Strong account-first overview and useful secondary data | Too many independent cards and shadows; secondary sections need fewer containers; account/metric/panel geometry should be shared; mobile stack is excessively long and visually fragmented |
| Transactions | Good KPI → filter → ledger/detail flow | Search/select/date/sort/button shells differ; table/detail panel should use canonical section/action styling; row actions should use shared icon actions |
| Savings | Clear action choice and goal model | Three bespoke action cards + hero + goals create layered softness; convert to shared action-card/section/progress patterns and flatten nested surfaces |
| Cards | Strong specialized payment-card visualization | Surrounding bank columns, empty states and summary cards are over-elevated; keep the card object bespoke but make all surrounding UI canonical |
| Credit | Good focal-card + debt/statement model | Stage, stats, tables and statement groups each use separate surface treatments; normalize panels, table actions, segmented controls and statement rows |
| Loans | Clear obligations and progress | Loan cards, toolbar, editors and action buttons use local geometry; normalize section/toolbar/action primitives and reduce large soft shadows |
| Lending | Useful master/detail model | Very large soft containers and custom person/action controls; define one master-detail surface and shared semantic action treatment |
| Recurring | Grouping by obligation type is understandable | KPI cards, group shells and row actions use mixed local styles; flatten groups and standardize table/list actions |
| Planning | Good forecast-first hierarchy | Dense grid of cards; forecast summary/account cards should share metric/panel primitives and use borders/spacing rather than repeated elevation |
| Attention | Comprehensive action center | High number of nested category containers and action styles; use tonal severity sections with shared rows/actions instead of card-on-card presentation |
| Reports | Appropriate analytics composition | Chart/KPI/insight panels need one shared report surface and spacing contract; remove residual soft elevation from every chart block |
| Settings | Logical tabs and grouping | Generic panels, action cards, forms and diagnostics still vary; all settings sections should use shared Surface/form/action primitives |
| Login / MFA | Simple, focused security flow | Resting inputs are visually too faint and card shadow is overly soft; use explicit field borders, stronger text contrast and restrained single-direction elevation |

## Responsive audit

### Desktop
- Preserve sidebar + sticky topbar.
- Reduce nested elevations and normalize panel gutters.
- Keep data-dense tables where appropriate.

### Tablet
- Use the same token system, not a separate visual language.
- Avoid converting every desktop column into independently elevated cards.

### Mobile
- Preserve bottom navigation and app-owned overlays.
- Reduce card count and surface nesting.
- Prefer section dividers, tonal groups and compact list rows.
- Maintain >=44 px coarse-pointer targets while keeping visual density controlled.

## Implementation guardrails

1. Shared geometry/elevation tokens live at the theme foundation.
2. AppShell navigation, branding, topbar, search/quick-entry chrome and mobile navigation are route-invariant; page-specific CSS must never target AppShell based on the active route.
3. New generic actions must use `Button`/`IconButton`.
4. New generic section shells must use `Surface`.
5. Generic text/select/date/textarea controls must use app-owned input primitives.
6. Tests should reject new `neo-*` JSX usage and new raw generic controls on routed pages.
7. Page-specific CSS may define domain layout, data visualization and semantic state, but not invent a parallel button/input/panel design system.
8. Dark/light themes must resolve the same semantic tokens; theme switching must not require page-specific overrides.
9. Final acceptance requires rendered desktop/tablet/mobile review across all canonical routes and auth states.

## Migration order

1. Foundation tokens + Surface/action/control primitives.
2. Shell, dialogs, owned popovers and auth.
3. Routed page generic actions and section surfaces.
4. Domain-specific cards/tables/list rows.
5. Responsive reconciliation.
6. Rendered QA, accessibility checks, duplicate-style guardrails and final screenshot review.

## #649 compatibility entry inventory — 2026-11-28

The ordered eager root entry has 80 direct imports; the late workspace entry has 5, including its 14-import approved-target aggregator. These 99 explicit entry-list references have no duplicate path. This is an entry-point inventory, not a claim that all effective CSS selectors have been deduplicated. Preserve the stage-5 eager/lazy cascade; moving rules across boundaries changes loading and route semantics. Generic control states (including composite focus and forced-colors outline) belong to `app-controls.css`; dense size roles belong to `ui-hardening-foundations.css`; shell/nav rules remain eager; workspace dark semantic surfaces are late and never own global chrome. Card indicator geometry is intentionally owned by the physical deck CSS. Regression: `tests/workspace-style-boundary-source.test.ts` guards unique/disjoint entry lists and lazy shell ownership. Further selector consolidation requires actual duplicate ownership evidence, not mechanical import reordering.

| Ordered entry | Sequence (relative to src/styles) |
|---|---|
| Eager root | `theme-surface-foundations.css` → `shell-navigation-foundations.css` → `save-progress-bar.css` → `workspace-heading-metrics.css` → `dashboard-metric-accounts.css` → `dashboard-panels-insights.css` → `transaction-filter-table.css` → `review-workspace-base.css` → `savings-workspace-base.css` → `credit-loans-workspace-base.css` → `recurring-table-base.css` → `settings-form-actions-base.css` → `quick-entry-modal-base.css` → `quick-entry-body-split.css` → `boot-screen-motion.css` → `root-responsive-coordination.css` → `row-action-controls.css` → `receivable-recurring-tail.css` → `inline-editor-layout.css` → `loan-action-editor.css` → `split-review-editor.css` → `reduced-motion-contract.css` → `auth-session-shell.css` → `mobile-more-navigation.css` → `frontend-audit-remediation.css` → `mobile-more-menu-layout.css` → `review-semantic-table-density.css` → `card-history-layout.css` → `navigation-review-card-mobile-layouts.css` → `semantic-color-contrast.css` → `account-shell-privacy-states.css` → `reporting-period-controls.css` → `technical-settings-panel.css` → `taxonomy-filter-controls.css` → `savings-workflow-history.css` → `recurring-operations-workspace.css` → `receivables-privacy-history.css` → `expanded-report-layouts.css` → `interaction-motion-states.css` → `cards-bank-stack-base.css` → `finance-icons-account-marks.css` → `mobile-finance-presentations.css` → `mobile-app-shell.css` → `mobile-finance-domain-layouts.css` → `mobile-reports-settings-editors.css` → `credit-loans-workspaces.css` → `owned-entry-popovers.css` → `cards-prototype-presentation.css` → `credit-usage-archive-security.css` → `desktop-update-panel.css` → `cards-v15-presentation.css` → `ui-hardening-foundations.css` → `visual-polish-overrides.css` → `navigation-action-contrast.css` → `owned-input-density.css` → `credit-overlimit-indicator.css` → `lending-person-suggestions.css` → `input-lending-mobile-density.css` → `brand-mark-system.css` → `privacy-toggle-touch-target.css` → `transaction-split-editor.css` → `planning-forecast-workspace.css` → `attention-contextual-actions.css` → `budget-rule-settings.css` → `command-palette-contextual-entry.css` → `reporting-period-state-overrides.css` → `dashboard-reconciliation-layout.css` → `durable-history-controls.css` → `dashboard-history-mobile-reconciliation.css` → `shortcut-history-controls.css` → `route-skeleton-system.css` → `content-entrance-motion.css` → `navigation-category-management-affordances.css` → `receipt-launch.css` → `category-icon-workspace.css` → `category-taxonomy-editor.css` → `taxonomy-transactions-mobile-layout.css` → `app-controls.css` → `not-found-page.css` → `../components/CardNetworkMark.css` |
| Lazy workspace | `approved-workspace-targets.css` → `account-iban-surfaces.css` → `dashboard-desktop-fidelity.css` → `dashboard-bankmark-chart-attention.css` → `dark-theme-surfaces.css` |
| Approved targets | `dashboard-approved-target.css` → `dashboard-route-shell-continuity.css` → `dashboard-desktop-alignment.css` → `transactions-desktop-shell.css` → `quick-entry-desktop-composition.css` → `savings-desktop-composition.css` → `loans-approved-target.css` → `credit-approved-target.css` → `lending-approved-target.css` → `recurring-approved-target.css` → `planning-approved-target.css` → `planning-approved-refinement.css` → `attention-approved-target.css` → `attention-approved-refinement.css` |

### #649 bounded effective-ownership consolidation

- Savings: `savings-workflow-history.css` owns base and <=980px grid tracks; `mobile-finance-domain-layouts.css` owns mobile card geometry and gaps. Removed earlier mobile action grid/padding and ledger-column values that the later mobile owner always superseded, plus duplicate display/grid declarations. `savings-desktop-composition.css` owns the desktop composition and mobile goal layout. Goals have actual text labels with explicit field identity and shared dense numeric roles, not positional pseudo-content. Action icon tones follow savings source.
- Credit: the canonical card-host mobile ledger owns one `attr(data-label)` rule; the six actual statement/purchase/repayment/deleted-history tables declare labels corresponding to their semantic column headers. The old repayment position rules predated the Statement column, mislabelled that column as amount, the amount as actions and omitted the actual actions label. Available credit styling is role-based; physical deck expiry/CVV widths are semantic, not child indexes.
- Planning/Recurring header widths, Lending description overflow and Dashboard primary-account color use explicit existing or added semantic roles. Intentional purely positional presentation (bounded stack depth, entrance stagger and repeating Lending avatar decoration) is not financial meaning. Legacy dashboard chart selectors remain to be checked against actual mounted consumers before removing dormant compatibility rules. No import reordering, new style layer, raised budget or finance-data change.
- Regression: added assertions to existing Savings QA to reorder/restore action and goal siblings synchronously; credit visual QA checks actual mobile labels against table headers and reorders/restores cells; source guards verify exact column schemas, field roles, scoped ownership. Final rendered acceptance is separate.

### #649 semantic contrast and dormant positional selectors

The active DashboardPage, DashboardRecharts and QA route no longer mount the old dashboard-grid/lower-grid/chart-panel structure. Removed its mobile positional ordering, legend and chart overrides; canonical approved sections retain explicit section identity. Positional presentation for bounded stack depth, decorative avatar cycling and entrance stagger remains intentional. Runtime theme tokens now own readable status text (light success/error/warning darkened), a separate solid destructive background for white text in both themes, and opaque focus ring colors. Direct luminance checks cover 56 foreground/background pairs, with minimum text ratios 4.98:1 light / 5.14:1 dark and focus ratios 5.55:1 / 6.44:1. The existing forced-colors composite outline contract remains. Planning removes desktop text substitutions and 7.9–11.1px table overrides in favor of shared readability roles, with actual heading/description, wrapping and tabular amounts. Rendered large-text, destructive confirmation and full matrix acceptance are pending; remaining typography/auth/autofill surfaces need review.

### #649 shared readability and preference evidence

Replace mobile shell 6.5–10px navigation/secondary text and finance presentation microtype with existing text-size roles. Keep six accessible navigation destinations with shrink-safe wrapping; transaction amount track is bounded, tabular and wrap-safe; full account route and recurring labels can wrap rather than silently truncate. Mobile inputs keep the Safari 16px floor and honor Large's 17px body role. Existing Planning, Login/MFA, Savings and other shared readability changes are retained. New existing theme QA geometry matrix covers large-text transaction layouts at 320/375/390/768/1440/2560; Planning extreme fixtures cover compact/wide desktop. Real-stack E2E exercises the actual Settings radios, waits for disposable server FinanceSettings readback, reloads authenticated workspace, verifies text-size and local theme, restores fixture preferences. Synthetic qa.html navigation alone does not prove durable finance persistence. Actual screenshots, browser and native gates remain pending.
