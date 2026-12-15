# Desktop web visual audit — 2026-12-15

## Owner scope and baseline

Audit every visible desktop web element, not mobile/tablet appearance. Correct evidenced defects in the shared web renderer so Windows inherits them; no Android, finance semantics, API, database or authentication-boundary change. Preserve established concept/UX standards and existing responsive regression gates. Desktop review targets 1100, 1440, 1920 and 2560 CSS px, light/dark, normal/compact/large text and meaningful visible states. No redesign.

Baseline develop 1208a2d707a80245da544d9e132a7a1c4e899a5b (push CI 49014763530 success); production main 9fd3bbf833bcae8bf76d0ca64ee5f98aeaaa131a (push CI 49004207364 success). Full blob tree comparison: only README, CHANGELOG, STATUS and previous audit plan differ; product and QA source identical. Prior 2026-12-12 audit accepted; this is a new visual inspection, not reopening the completed logic plan. #727 owns unrelated Windows v1.7.8 publication metadata; preserve and reconcile its newer STATUS at integration. Other open PRs #728–731 dependency updates.

Evidence: [main run 49004207364](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/49004207364), visual artifact 16629608695, downloaded and directly inspected 24 main-route light/dark overview images, eight extreme fixture images, eight modal/control images, plus 1100px recurring evidence. Synthetic QA data only. This is not exhaustive: remaining desktop artifact states have not been independently visually accepted. Browser connector unavailable outside originating browser context; no authenticated live session or runnable local repository checkout available.

## Checklist

- [x] I1 Shared desktop heading actions — implementation complete, validation pending.
  - [x] I1.1 Keep direct buttons and icons intrinsically sized; allow the group/header to wrap rather than shrink individual controls at desktop breakpoints.
  - [x] I1.2 Add actual DOM geometry assertions to the existing desktop route matrix, preserving all existing gates.
- [x] I2 Recurring desktop row management — implementation complete, validation pending.
  - [x] I2.1 Give actions sufficient column width and keep lifecycle controls grouped, retaining payment primary, existing linked-loan alignment, tooltips and handlers.
  - [x] I2.2 Extend existing rendered recurring geometry QA to reject fragmented management controls at desktop widths.
- [ ] I3 Complete element/state audit and remaining corrections.
  - [ ] I3.1 Inspect all remaining desktop screenshots and reproduce findings in exact-head running application: shell/navigation, every route and scrolled section, settings tabs, charts, lists, forms, dialogs, popovers, tooltips, controls, keyboard focus, loading/empty/error, large data and text. Record per-surface acceptance and evidence; distinguish intentional privacy/focus behavior.
  - [ ] I3.2 Correct verified remaining issues with relevant regression assertions; login service-error correction written, transaction column allocation investigation pending. Do not truncate finance text or alter auth security.
- [ ] I4 Windows parity, validation and integration.
  - [x] I4.1 Verify shared renderer ownership: Windows packages the shared dist build, not a second frontend.
  - [ ] I4.2 Run focused rendered checks and inspect corrected screenshots; confirm raw CSS/JS caps and relevant existing regression gates, Windows packaging/renderer/lifecycle evidence on exact coherent Ready head.
  - [ ] I4.3 Integrate via protected develop PR when all required gates pass; retain release boundaries and verify eventual matching Web/Windows release.

Implementations 2/4 completed (source) · Sub-implementations 5/9 completed. Accepted/validated fixes 0/3. Baseline CI success is not candidate validation.

## Evidence and defect ledger

| ID | Evidence | Finding and intended correction | State |
|---|---|---|---|
| V01 | desktop-credit-normal-normal-1440.png; recurring-remediation-1100.png | Header actions squeeze icons and wrap short Greek button labels inside individual controls. Shared workspace heading sizing and wrap rules, no change to action behavior. | Source + QA written; candidate screenshots pending |
| V02 | desktop-recurring-normal-normal-1440.png; recurring-remediation-1100.png | Active recurring row management controls split irregularly (isolated delete, or edit detached from management peers). Keep management controls together and align linked-loan columns. | Source + QA written; candidate screenshots pending |
| V03 | desktop-transactions-extreme-normal-1440.png | Dense account/category columns wrap long names excessively with detail pane present; history filter label wraps. Reproduce ordinary and long Greek data with detail open/closed and preserve complete information before choosing correction. | Open; investigate |
| V04 | Login retry screenshots, light/dark; LoginScreen.tsx invalid expression | Service/network failure paints both credential fields invalid even though the credentials were not rejected. Distinguish invalid-credential errors from operational failures without changing auth behavior or alert accessibility; add specific tests. | Source + SSR/rendered regression assertions written; candidate screenshots pending |

Overview captures did not establish additional gross clipping/overlap; this is not a pass for all controls. Do not remove intentional keyboard focus indicators or masked data placeholders. Check contrast and interactive states with actual browser geometry and inspection rather than aesthetic inference.

## Checkpoint A — initial source batch

Branch `fix/desktop-web-visual-audit-20261215`; draft PR against develop. Current checkpoint commit contains V01/V02 source and regression assertions; no candidate checks run locally. No production deploy, Windows installer publication or merge. Existing CSS baseline 559.9/560 KiB raw and JS 525.8/528 KiB raw: especially tight budget, check actual production build, optimize only redundant equivalent CSS if needed; never relax caps. Existing CI mobile/tablet regression guards remain intact, but no mobile/tablet audit or feature work.

Next exact action: inspect draft CI on current head, obtain a runnable checkout/desktop browser or current CI artifacts, inspect remaining desktop states and correct V03 plus any new verified defects; verify V04. Reconcile #727/develop before Ready. Run focused existing QA first; one coherent final full gate including Windows. Inspect generated evidence directly. Do not mark audit or release complete while coverage, build, CI or visual acceptance is pending.

## Checkpoint B — login error presentation

V04 source correction: share canonical invalid-credential message between session hook, login form and synthetic QA fixtures. Only actual rejected credentials mark the two fields invalid; service, network, rate limit, expired/revoked session and other operational alerts remain readable form-level alerts with retry available. No status classification, auth flow, credential validation, MFA or API changes. SSR tests distinguish field invalid markers and existing keyboard/browser retry QA asserts both field and shell state. Existing synthetic login invalid copy normalized to the actual production copy; production wording unchanged. Candidate execution pending. I3.2 remains partial until the remaining audit findings are resolved. Counters unchanged: implementations 2/4 · sub-implementations 5/9; source fixes V01, V02, V04, validated 0/3.
