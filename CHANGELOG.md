# Changelog

All notable MyFinHub changes are recorded here. Release artifacts remain available from [GitHub Releases](https://github.com/MariosGiannakaras/MyFinHub/releases).

## [Unreleased]

## [1.7.10] — 2026-12-18 (Web/API production and Windows desktop)

- Desktop-first workspace density (#738 / #741): adaptive shell and compact shared metrics/empty states, responsive Recurring operations and payment history, compact Lending master/detail and all-person history access, Credit activity-first hierarchy and bounded artwork, and Savings source/movement/goal composition. Preserve financial semantics, privacy, accessibility and smaller-view Web compatibility.
- Accepted 5/5 implementations and 10/10 sub-implementations; [integrated develop CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/50158320281) SUCCESS. Exact Ready CI 50153732467 and direct CodeQL 50152278631 passed; 2949 tests, 1265 focused Chromium captures and direct artifact acceptance, Windows/WebKit/performance and existing bundle caps. No dependency, API, database or Android changes. Version-only package metadata.
- 5/5 implementations · 10/10 sub-implementations accepted and integrated. [#742 release](https://github.com/MariosGiannakaras/MyFinHub/pull/742): exact main `af44be8a95530b52efed12fbf4d5a40c7c1d7910`, tree `25e6c3e6c5b5280d6a4057c3a11a326ccf5adf08` identical to accepted Ready and tested merge. CI 50173254482, direct CodeQL 50173254388, Real Stack E2E 50173254411 SUCCESS; 2949 tests, 1265 focused Chromium screenshots, 24 full-page captures, zero retries/fallback; 12 selected release screenshots directly reviewed, no blocking finding. CSS soft warning retained; optional 216-image matrix skipped. [Main CI 50181310289](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/50181310289) and [Production Smoke 50181414365](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/50181414365) SUCCESS, Vercel READY exact SHA and canonical alias mgfinhub.vercel.app. Owner-created immutable tag `myfinhub-v1.7.10` resolves to exact main. [Windows release 50256152401](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/50256152401) installed-package validation, ancestry/version, SHA-256 generation and publication SUCCESS. [Stable release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.10) published 2026-12-18 08:28:36 UTC. [Installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.10/MyFinHub-Setup-1.7.10-x64.exe) 157,832,974 bytes, GitHub SHA-256 `029edff88d15c24cc9887d4f29fdb4d7648ed028f0a1228284a68efd9fa8320c`; [checksum asset](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.10/MyFinHub-Setup-1.7.10-x64.exe.sha256) 97 bytes, GitHub SHA-256 `54e0fa65086f506a9286f364eb93b02843b7adf9415a20402b9c2fce5f166946`, independently matches SHA-256 of expected ASCII installer hash, two spaces, exact filename and CRLF. Unsigned personal-use installer (publisher log confirms signing disabled). Independent binary download/hash recomputation not performed. No API/schema/data/Android changes.

## [1.7.9] — 2026-12-17 (Web/API production and Windows desktop)

- Desktop workspaces: consistent headings, loading axes, readable cards and charts, transaction table and detail layout, and aligned Settings, Credit, Recurring and Savings workspaces at 2560×1080 and 3840×2160.
- Refine authentication expiry feedback, shared responsive presentation, Profile fields, provider artwork on light tiles, recurring actual payment history and ordinary split details without changing financial semantics, session authorization or data history.
- Accepted #732 and #733–#736; strategic scope 12/12 implementations and 24/24 sub-implementations accepted and integrated. [Final integration CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/49897526415) SUCCESS at `8cc9443`; 2,949 tests, 1,234 Chromium captures, all required Windows/WebKit/CodeQL/performance gates. [Exact visual acceptance and closeout](https://github.com/MariosGiannakaras/MyFinHub/pull/736#issuecomment-7797553120). Compact 1280px category/selector wrapping with detail rail open remains a documented nonblocking limitation.
- Version-only root/desktop manifest and lock root updates. No dependency, API endpoint, database migration, production data or Android change intended. Protected #737 squash to main `e10b6ed1890acf51279c7faa03f8062d5d9a3a1b` matched the accepted full unified diff. [Main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/50037714379), [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/50037848814) and [Windows Desktop Release](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/50041841099) SUCCESS; [immutable release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.9) published with versioned x64 installer and SHA-256 asset, unsigned personal-use build. Independent download/hash recomputation not available through current connector; workflow integrity and publish steps verified.

## [1.7.8] — 2026-12-12 (Web/API production and Windows desktop)

- Credit: stable normal PAN typography, readable legacy long PAN, centered physical faces and isolated inline card-details editor, with confirmed receipt, same-card identity and auth-scope protection; no vault/API contract change.
- Transactions: on-demand export choices, accessible single native row selection, shared reporting-month hierarchy and explicit all-history scope. Quick Entry: clear selected intent and temporary preset state.
- Recurring: canonical overdue/upcoming/undated group presentation and distinct actual versus estimated amounts/history, wrapping amount helpers and reachable actions at narrow desktop/tablet sizes. Savings: masked derived percentages and progress geometry, explicit unknown income denominator. Shared visible responsive heading naming.
- Windows lifecycle QA: wait on the original packaged process handle; retain timeout, normal exit, no orphan backend and installer checks. No change to desktop product behavior or gate thresholds.
- All six implementations and thirteen sub-implementations accepted; [UI/UX acceptance](https://github.com/MariosGiannakaras/MyFinHub/pull/723#issuecomment-7654206265) (78 directly inspected images), [Windows follow-up acceptance](https://github.com/MariosGiannakaras/MyFinHub/pull/724#issuecomment-7655530310), and [integrated develop CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/48997493389) SUCCESS at `742e07ef8db3fd1d7ebc30d8ba1805c877e093c7` (2,941 tests, 1,163 focused Chromium captures, no retries/fallback, WebKit/Windows/CodeQL/PostgreSQL and performance). New patch identity for the functional batch following verified Web/API v1.7.7. [Release acceptance](https://github.com/MariosGiannakaras/MyFinHub/pull/725#issuecomment-7656537920) confirms full CI 49000199436, direct CodeQL 49000199384, Real Stack E2E 49000199395 and direct review of 48 release images. #725 protected squash to main `9fd3bbf833bcae8bf76d0ca64ee5f98aeaaa131a` with identical accepted tree; [main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/49004207364) and [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/49004280034) SUCCESS; Vercel canonical production alias serves exact new SHA. No new dependencies, API/server/schema migrations, Android or production data actions. Windows installer publication verified.
- **Windows publication verified:** [Windows Desktop Release 49017913893](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/49017913893) SUCCESS (installed-package validation and publication); stable [v1.7.8 release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.8) published 2026-12-12 19:50:01 UTC, not draft/prerelease. Immutable tag resolves directly to validated main `9fd3bbf833bcae8bf76d0ca64ee5f98aeaaa131a`. [Installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.8/MyFinHub-Setup-1.7.8-x64.exe) 157,800,752 bytes, GitHub asset SHA-256 `63c195d9d74ede93eb868e19d9ee5b4958057ebeae17b399dc783544faa3497f`. [Checksum asset](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.8/MyFinHub-Setup-1.7.8-x64.exe.sha256) 96 bytes, SHA-256 `34d0b965ef3ad4019b2f7a7137081b323f7f7d48ee66108ee267af0c68996908` independently matches the expected ASCII installer hash, two spaces, filename and CRLF record. Publisher logs confirm unsigned personal-use build (no code-signing certificate); SmartScreen may warn. Independent re-download and full binary hashing not performed. Earlier v1.7.6 immutable assets remain rollback options; v1.7.7 was Web/API only, superseded by v1.7.8.

## [1.7.7] — 2026-12-11 (Web/API only; superseded by v1.7.8)

- Transactions: private local downloads of the complete current filtered/sorted ledger as genuine Excel (.xlsx), UTF-8 TXT or CSV; all-history scope, typed numeric amounts, formula-safe text and money-reveal protection. Correct chronological balances, signed totals, reviewed legacy correction/restore, duplicate drafts and linked fees.
- Quick Entry, Planning, recurring, loans and credit: corrected valid inputs, writeoff person/account semantics, scheduled subcategory provenance, durable reviewed actions, save-and-new receipt handling and guarded definition deletion.
- Reversible category/subcategory retirement and restoration; archive/restore lending persons without deleting financial history or outstanding receivables. Atomic previous-month budget copying, reviewed counterparty merge/unused deletion and safe custom bank lifecycle.
- Theme, contrast/focus, account/IBAN controls, authentic card/provider artwork, responsive ledger, Reports, Dashboard and navigation refinements; canonical forecast/attention projection reused without changing finance math.
- All 64 original changed files independently reviewed, including reworked or rejected unsafe changes. Implementations 5/5 · sub-implementations 14/14 complete. Integrated #716 into develop `4db15117b278e8925ad6d5203e8f6da6d46b0545`; [integration CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/48804253499) passed. No new migration, API endpoint contract, dependency, Android or production data change. Initial Web/API v1.7.7 promotion (#717) passed production smoke, but its main push Lighthouse gate failed. The bounded follow-up (#718–#720) was accepted on develop and promoted through #721 to main cbc91146235b2a5f7485fdf6efb0a210909ec04e. [Main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/48876962100) and [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/48877106016) passed; Vercel production alias serves exact released SHA. No Windows v1.7.7 publication occurred; v1.7.8 supersedes this Web/API-only milestone.
- Performance recovery: reduce repeated expense-allocation/budget matching and Dashboard date formatting, align shared QA dialog lazy lifecycle with production, and retain conditional mapped CPU evidence on a failed scored audit. [Develop integration CI 48866679645](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/48866679645) passed all required gates (2,932 tests, mobile Dashboard 66/65, budget mutation 676 ms). See STATUS.md for exact release gates and evidence; no new dependencies, migrations, production data actions or Android changes.

## [1.7.6] — 2026-12-09 (Web/API production and Windows desktop)

### Accepted finance, privacy and maintenance milestone (#649 / #701 / #704 / #713)

- Canonical shared purchase groups, immediate neutral settlement versus genuine advance, exact personal expense splits, linked repayments, signed spending and credit history, stable category and merchant identity, explicit legacy confirmation and checked revisioned imports.
- Evidenced non-card principal/interest/fee accounting and complete or explicitly incomplete net worth, distinct available funds, assets and liabilities. No inferred historic principal or new payoff simulator.
- Common in-session amount visibility with safe reset; deterministic per-event running balances; explicit recurring due-cycle targets, partial/settled receipts, dated expected prices and overdue/upcoming/paid chronology; coherent forecast, budget and Attention. No invented postings or silent history rewrite.
- Contextual bank/cash exchange, gift/refund and existing lending shortcuts; shared economic colors with textual states; optional needs/wants analysis and separate savings contributions. Exact metadata and history guards preserve revisions and receipts.
- Accepted compatible dependency maintenance and Windows audit diagnostics (#655/#709–#711); retain deferred chart upgrade and known moderate build-chain advisory, unchanged bundle/security/performance limits. Preserve owner/AAL2, RLS, native contract safeguards and separate Android ownership.
- **Schema and production:** all four ordered migrations applied and verified (74/74); unchanged aggregate finance/history/Storage counts, exact affected invoker functions/grants and validated constraint. Owner waived new hosted backup/independent restore for this release, not performed. [#702](https://github.com/MariosGiannakaras/MyFinHub/pull/702) merged to main `f0441fd31fb60b0b8bd82a83ef9588c86489c876`; [CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/48263757626) and [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/48263864165) SUCCESS. Actual production Vercel SHA matches. [Windows Desktop Release 48272392802](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/48272392802) SUCCESS; stable [v1.7.6 release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.6) published 2026-12-09 at 09:41:15 UTC. Tag resolves to exact released main `f0441fd31fb60b0b8bd82a83ef9588c86489c876`. [Installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.6/MyFinHub-Setup-1.7.6-x64.exe) 157,545,801 bytes, GitHub asset SHA-256 `64461eec43e789bec8f0dcd1d3c65f55f831db1b33891c876d31fd0107edd99e`. [Checksum asset](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.6/MyFinHub-Setup-1.7.6-x64.exe.sha256) 96 bytes, asset SHA-256 `53183815a6cbf0a556bc110741decda8ef2728d912f3bd2f5612cb4a7cfed9b5` exactly matches independently calculated digest of the expected ASCII hash/filename/CRLF record. Publisher verified tag/version, installation lifecycle and installer integrity; signing disabled (unsigned personal-use build). Authenticated release metadata verified, but independent download/hash of actual EXE bytes and PE version/signature inspection unavailable in this environment. No claim of those additional checks. Older published assets remain immutable. [STATUS.md](STATUS.md) owns current release evidence.

## [1.7.5] — 2026-12-04 (Web production and Windows desktop)

- **Desktop-first UI/UX (#649, #691):** consolidate finance badge geometry and theme ownership, shared input and quiet action controls, Dashboard hierarchy and IBAN copy, category labels, Planning account names, transaction filters, Attention surfaces and card editor presentation. Preserve responsive/accessibility, finance and security contracts. Accepted in develop.
- **Settings (#693):** reflow appearance choices according to actual available panel width, contain all Greek radio labels at compact desktop widths and large text, preserve accessible controls and theme/size preference behavior.
- **Release reconciliation (#692):** document the independently verified published v1.7.4 installer checksum and synchronize existing version metadata; preserve the immutable earlier release.
- **Schema/runtime:** no new API, migration, desktop host or dependency changes in the accepted UI batch; no Android change.
- **Validation:** accepted develop `a5358cb157371e6c42e58aa6fcfc3e62a7c7c8e4` passed CI 47188403161; exact Ready CI 47225731894, CodeQL 47225731924 and isolated Real Stack E2E 47225731898 passed. 353 files / 2738 tests, all eight required jobs, direct inspection of 20 representative screenshots, Web/API audits zero. No hosted recovery claim or relaxed limits.
- **Release:** Web and Windows released from `466ab4730d44e7e29618d1a0bf43c9ddf27c353c` on 2026-12-04. [Main CI 47300224388](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47300224388), [Production Smoke 47300320277](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47300320277) (exact deployed SHA) and [Windows publisher 47308913228](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47308913228) SUCCESS. Owner independently downloaded the [official installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.5/MyFinHub-Setup-1.7.5-x64.exe) and checksum asset in Codespaces: `sha256sum -c` OK, 156,896,619 bytes, [published SHA-256](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.5/MyFinHub-Setup-1.7.5-x64.exe.sha256) `d343698df3e2e972148be2677418a6399a3591cf347fb966aa04858ca1e4ac00`, exactly matching authenticated release metadata. Unsigned (publisher log confirms signing disabled). Version identity follows the exact tag and build log; no independent PE version/signature inspection claimed. [independent verification](https://github.com/MariosGiannakaras/MyFinHub/issues/655#issuecomment-7408780549).

## [1.7.4] — 2026-12-02 (Web production and Windows desktop)

- **Planning (#687):** constrain row action menus to the visible table and viewport, allow internal scrolling, and preserve long amounts at compact desktop widths.
- **Dependency maintenance (#655, #680–#683):** consolidate compatible Web/API/Windows and CodeQL updates, retaining the current chart stack until the unchanged chart bundle budget can be met. Resolve newly reported desktop tar/minimatch build-chain advisories through scoped patched versions, retire the obsolete advisory exception, and fail closed on incomplete audit results. Retain the existing audit threshold, bundle budgets and installer gates.
- **Schema:** all 68 migration files unchanged; no hosted database action required by this release delta.
- **Release:** Web and Windows released from `d952abf959923c70e5e1d8847900383c99c3dea7` on 2026-12-02. [Main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46893034567), [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46893156327) and [Windows publisher](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46897660385) passed. The [official installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.4/MyFinHub-Setup-1.7.4-x64.exe) is 156,896,893 bytes; owner independently downloaded the published assets in Codespaces and verified the [published SHA-256](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.4/MyFinHub-Setup-1.7.4-x64.exe.sha256) (`ad9efa6adfd76e27ebfd506bce0413b81b3d716dee6105aaaceb3b43483f78d9`) on 2026-12-03. Unsigned (publisher log confirms signing disabled). The publisher performs a separate build, so the earlier package-validation artifact's hash is not the public installer hash. [#655 verification](https://github.com/MariosGiannakaras/MyFinHub/issues/655#issuecomment-7382093303).

## [1.7.3] — 2026-12-01 (Web production and Windows desktop)

- **Planning (#679):** keep Greek movement types intact and row actions fully visible beside scrollbars, including at the width observed in the Windows app at 120% zoom.
- **Keyboard navigation (#679):** focus the named content region on route changes and 404 recovery. Page titles remain semantic headings outside the focus order.
- **Schema:** this patch changes no Supabase migrations.
- **Release:** [Main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46603281900) and [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46603376376) passed at `4d0709fcc4067f0f9ea0640900e9d0c38a802da6`. The [Windows installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.3/MyFinHub-Setup-1.7.3-x64.exe) independently matched the [published SHA-256 checksum](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.3/MyFinHub-Setup-1.7.3-x64.exe.sha256). Authenticode status is **NotSigned**.

## [1.7.2] — 2026-11-30 (Web production and Windows desktop)

- **Visual and accessibility fixes (#649, #674):** correct Dark loading, date filters, card editor chrome and provider marks. Keep Greek labels, rule selections and Command Palette shortcuts readable in compact layouts. Separate backup timestamps from their localized revision metadata.
- **Savings goals (#674):** identify and focus the invalid field, keep the new-goal title stable until save completes, and bring the projection into view when opened.
- **Schema:** the candidate uses the same 68 Supabase migrations as v1.7.1.

- **Release:** [Main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46392998634) and [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46393114822) passed on `e7834c3688e28b7a1000c4129b3865118a0d4e7e`. The [Windows installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.2/MyFinHub-Setup-1.7.2-x64.exe) matches the independently checked [published SHA-256](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.2/MyFinHub-Setup-1.7.2-x64.exe.sha256). Authenticode status is **NotSigned**. Windows may display Unknown publisher or SmartScreen.

## [1.7.1] — 2026-11-29 (Web production and Windows desktop)

- **Whole-app remediation (#649, #654, #671):** accepted responsive UI/keyboard and dark-theme corrections, canonical reporting and forecast source provenance, lifecycle/receipt and history safeguards, account/provider/recurring artwork upload reservation and recovery, Windows startup/backup/installer regression coverage and immutable 216-image evidence. Three unresolved owner policy decisions remain excluded. See the [roadmap acceptance](docs/audits/WHOLE_APP_REMEDIATION_649_PLAN.md) and [release plan](docs/tasks/ISSUE_641_V1_7_1_PATCH_RELEASE.md). No Android source changes.
- **Authentication UI (#641, PR #642):** preserve the actual sanitized Greek login failure message instead of coercing it to boolean and rendering an empty alert. Regressions assert real readable alert text/geometry across Login, TOTP/MFA sibling states, dark/light responsive screenshots.
- **Packaged Windows auth transport (#641):** fix strict same-origin validation for the *explicit packaged* direct `http://127.0.0.1:<port>` backend under `NODE_ENV=production` without weakening production browser HTTPS, CSRF, owner authorization, TOTP/AAL2, RLS or session provenance. Synthetic real Express POST login/MFA/logout and adversarial origins are covered by tests; no owner credentials used.
- **Production schema:** ten ordered migrations applied. The hosted migration ledger matches all 68 release migrations and the aggregate integrity checks passed. The owner waived a new hosted backup and restore rehearsal for the test-data release. [Hosted verification](https://github.com/MariosGiannakaras/MyFinHub/pull/645#issuecomment-7256000112) · [Owner authorization](https://github.com/MariosGiannakaras/MyFinHub/pull/645#issuecomment-7255956973)
- **Release:** Web production and the Windows tag were validated at commit ba794c6292074eb47898b77c43bae7d105f12ee7. [Main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46263651657) and [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46263707592) passed. The public [Windows installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.1/MyFinHub-Setup-1.7.1-x64.exe) is 157,050,138 bytes and its SHA-256 matches the [published checksum](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.1/MyFinHub-Setup-1.7.1-x64.exe.sha256). Authenticode status is **NotSigned**. Windows may display Unknown publisher or SmartScreen. [Windows release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.1)

## [1.7.0] — 2026-10-28 (Web production and official Windows desktop release)

#### Released
- **UI and Card Vault (#631):** align Card/Credit and Settings/finance workspaces with approved responsive and accessible visual interactions, and enforce 4×4-digit PAN input, real non-expired card expiry and three-digit CVV on **new Web/API writes** while preserving legacy encrypted-secret reads. The stricter API can reject incompatible older Android writes and legacy-vault synchronization attempts. The owner accepted that Android remediation is independently owned under Android issue #155, not part of the Web/Windows release.
- **CI security tooling (#634):** upgrade pinned CodeQL action initialization and analysis to v4.39.1 without lowering security gates.
- **Windows toolchain (#633):** upgrade electron-builder to 26.18.0, retaining existing installed-launch, installer and audit requirements.
- **Web/desktop dependency reconciliation (#632):** integrate accepted React, lucide-react, Vite and Vitest dependency updates and the coherent desktop-linked root lock snapshot.
- **Web production:** `main@78325762d564d0aa04cc576d04e1f22b5c8d2871`, [post-merge CI #40747087720](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40747087720) SUCCESS, Vercel READY with matching SHA and [Production Smoke #40747517708](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40747517708) SUCCESS. **Windows:** [official immutable v1.7.0 release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.0), [publisher #40751293666](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40751293666) SUCCESS with 156,806,181-byte installer and published SHA-256 manifest. Publisher generated the hash from the build; no independent byte-for-byte release download check is claimed. **Unsigned personal-use Windows build**, so Unknown publisher/SmartScreen may appear. No new schema migration, finance rewrite, Android source change, or independently verified full PostgreSQL+Storage disaster restore (v1.7-scoped owner waiver). An empty login error text rendering defect in the published desktop client is tracked separately by issue #641 / PR #642; the immutable v1.7.0 installer is not retroactively modified.


## [1.6.0] — 2026-10-25 (Web production and official Windows desktop release)

#### Added
- Shared four-digit owner PIN privacy gate for Web and Windows, backed by owner+AAL2 session-bound unlock tickets, rate-limited server verifier, device revocation and inactivity lock. Native Android support remains a separate deployment compatibility prerequisite before activation.\n- Windows-installed first-run local backup catalog, verified SHA-256 finance snapshots from live owner+AAL2/PIN-authorized server reads, scheduled daily checks while the Desktop is open, retention/history, chosen local folder and explicit guarded restore confirmation; not a full PostgreSQL/Storage disaster-recovery dump.\n- Approved advanced finance work (#588): secure owner-reviewed reconciliation; itemized receipt OCR/matching; multi-source purchases and linked fees; merchant/beneficiary identities; 30/60/90-day cash-flow scenarios; variable recurring commitments; subcategory budgets with carryover and known-due projections; credit repayment estimates, editable actual loan payments, lending write-offs and savings-goal projections.
- Owner-approved canonical 20 expense / 6 income taxonomy with aliases, recurring/purpose compatibility and non-destructive future budgeting. **Source only until an authenticated owner+AAL2 live finance-state save.**
- Cross-session finance Undo/Redo/history guards for irreversible import and committed card-vault secret deletion; historical and RLS boundaries preserved.

#### Changed
- Dashboard three-account card responsive composition, account-filtered Transactions navigation, accessible chart metadata, receipt/loan/card interactions and source-aligned lazy route rendering.
- Real database save-progress feedback and login six-digit automatic MFA verification, with audit and history consistency.
- Preserved production CodeQL, Playwright WebKit, mobile Lighthouse and Windows packaging performance/security thresholds; corrected CI runner contention and performance fixture parity without weakening gates.

#### Completed user-journey reconciliation (#616 / #618)
- Recurring bill payment now originates only from its own Recurring page; Attention and Command Palette focus the exact bill, and editing a linked payment retains its recurring identity across reload without conflating independent expenses.
- Reports and due-item shortcuts navigate to the originating transaction, credit card or obligation; clarified shared-pool savings goals, device-local receipts, data-backup exclusions and history-preserving account deletion blockers.
- Updated root HTTP parser dependency to patched body-parser 2.4.0 and Windows packaging to patched Electron 43.8.3 plus undici 7.30.1/6.29.1, without weakening the existing security-audit policy or application access controls.

#### Fixed (pre-release integration audit)
- Reconciled Recurring subcategory identity on rename/move/retirement, and corrected target-month budget due projection without silently suppressing unrelated similarly named bills or claiming variable estimates are exact.
- Preserved actual OCR receipt grand-total currency even when another line mentions EUR.
- Reconstructed historical receivables only from exact reconciled import evidence, and rejected overflowing cumulative savings-goal scenarios instead of capping them to false financial totals.

#### Release boundary
- Web v1.6.0 is deployed from `main@e4ef4123` (Production Smoke #40182089518 SUCCESS). All six versioned Supabase migrations applied without changing the finance revision/history/Storage counts. The [official Windows Desktop v1.6.0 Release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.6.0) is published from the same main SHA after [Windows publisher #40201433817](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40201433817) SUCCESS, with separate SHA-256 manifest. The v1.5.0 tag and binaries remain immutable. Owner explicitly accepted production rollout without an independently verified full Postgres+Storage restore; no backup-restore PASS is claimed. Android native ticket support is a separate workstream, and shared global PIN remains unconfigured.


## [1.5.0] - 2026-10-14

### Added
- Owner-managed recurring/subscription service-brand assets, including independent service-artwork registration, replacement and lifecycle handling behind owner + TOTP/AAL2 + RLS.
- Account IBAN metadata management and privacy-safe copy/masking, and cross-surface category icon packs with owner-controlled preferences.
- Expanded regression coverage for card-vault cleanup, large financial datasets, keyboard accessibility and responsive account/transaction management.

### Changed
- Reconciled shared UI primitives, visual hierarchy, motion and reduced-motion behavior across Dashboard, Transactions, Savings, Cards, Credit, Loans, Lending, Recurring, Planning, Reports and Settings.
- Improved contextual finance actions, stateful empty/error/loading experiences and desktop/mobile dialog geometry.
- Made the repository-root Windows `INSTALL_MYFINHUB_WINDOWS.bat` start local development by default, with explicit clean-install and packaged installer modes.

### Fixed
- Guarded persisted card-secret deletion intent and serialized encrypted-vault cleanup after durable finance changes, without removing historical finance events.
- Stabilized rendered browser QA by capturing transient loading skeletons atomically and recording named large-state route times without relaxing strict performance budgets.
- Avoided unnecessary historical account-balance scans for hidden Reports charts and reused authoritative period balances, bringing the large-data Reports readiness to 2,820 ms under the unchanged 5,000 ms gate.

**Release validation:** this release completed exact-head Chromium rendered QA (including strict large-dataset route readiness), WebKit, Lighthouse, CodeQL, isolated real-stack security and Windows packaging gates. Four ordered forward-only Supabase migrations were applied and verified at 52/52 before Web production deployment. Production promotion was verified by deployment-SHA-pinned event-driven smoke; the controlled Windows installer is published from the same immutable release tag.

## [1.4.0] - 2026-10-06

### Changed

- Completed the owner-intent UI/UX reconciliation across Dashboard, Transactions, Savings, Cards, Credit, Loans, Recurring, Reports and Settings, including the semantic Dashboard order Μετρητά → Μισθοδοσίας → Αποταμιευτικός and deliberate empty/responsive states.
- Upgraded the supported application, API and packaged Windows backend runtime from Node.js 22 to Node.js 24 while keeping the existing finance, authentication and persistence contracts unchanged.
- Unified the app-wide visual system around semantic premium-fintech surfaces and shared control primitives, retiring generic neumorphic chrome while preserving specialized financial objects and responsive information architecture.
- Reconciled the Dashboard shell and primary account cards with the approved design direction: the desktop Quick Add lives in the shared topbar, duplicate desktop command search was removed from the sidebar, account history uses realistic balance movement, Dashboard IBANs stay masked, non-savings cards show absolute 30-day balance movement and the redundant duplicate account action was removed.
- Adopted the owner-supplied MyFinHub PureVector identity across web/PWA and Windows desktop, including true-vector masters, browser favicon fallbacks, explicit PWA install/maskable assets and vector-backed Windows icon packaging.
- Deferred Dashboard Recharts until after first paint with a bounded fallback, while visual QA waits for steady-state chart rendering before capturing evidence.

### Fixed

- Corrected cross-app dense-text readability, dark-theme semantic surfaces, provider-brand presentation, transaction detail wrapping, tablet transaction geometry, bright-card contrast and wide-screen finance workspace composition.
- Enforced 48px Dashboard account-action and IBAN-copy interaction targets on mobile, and a real 48×48px IBAN copy hit area on wide desktop while keeping the visible icon compact.
- Kept the wide-desktop Dashboard IBAN copy affordance visibly discoverable at rest without changing masking or full-value copy behavior.
- Allowed long custom primary-account names to wrap to two lines and let cards grow safely without overlapping IBAN, chart or action content.

### Security & reliability

- Added a read-only monthly/manual dependency-health workflow and runtime/dependency reporter; update discovery never upgrades packages automatically and major updates remain explicit review candidates.
- Preserved the patched `shell-quote` 1.12.0 transitive resolution, refreshed the supported Node 24 toolchain/dependencies, and updated CodeQL Actions to v4.38.2 while retaining the existing high-severity audit gates.
- Added bounded retry handling for the exact transient Lighthouse Chrome-launcher startup failure without changing any performance, accessibility, LCP, CLS or TBT threshold.
- Expanded durable regression locks and the batch-first execution contract so repeated UI/CI failure classes are caught by narrow preflight before expensive final validation.
- Patched the desktop build graph's transitive `undici` resolutions to 7.30.0 and 6.29.0 within their existing parent ranges, clearing newly published high-severity advisories without changing parent toolchain versions.
- Routed automated Dependabot updates for root npm, API npm and GitHub Actions through canonical `develop`, preserving `main` as release-only.
- Re-run Windows Desktop, First Run and Clean Launch validation when `.nvmrc` changes, because the packaged backend runtime copies the active Node executable.
- Added weekly `/desktop` Dependabot coverage targeting `develop`, grouping minor/patch desktop-toolchain updates while leaving Electron major upgrades manual.
- Re-run Windows Desktop and Clean Launch validation when root Vite/TypeScript build configuration or packaging build-helper scripts change, so installer-affecting build inputs cannot bypass Windows gates.
- Updated the Windows desktop host from Electron 43.3.0 to 43.7.0 on the existing 43.x line to clear newly published high-severity advisories and restore the required npm audit gate.
- Extended rendered regression coverage for Dashboard account metadata, touch targets, long-name layout, copy interaction geometry, responsive overflow and deferred chart steady state.

## [1.3.0] - 2026-09-28

### Added

- Durable cross-session Undo/Redo and Change History stored outside FinanceData/backups under the owner+AAL2 boundary.
- Owner-only account metadata management, including IBAN handling and provider/account metadata.
- Cadence-aware recurring obligations with monthly, multi-month, annual and multi-year schedules.
- Persisted savings goals, account/device management, per-card credit statement boundaries and the final redesigned desktop/mobile workspace.
- Active-device session registry enforcement and refreshed financial-provider brand metadata in production.

### Changed

- Completed the canonical redesigned MyFinHub application and promoted it to production while preserving the established finance/accounting engine.
- Consolidated privacy state, Reports budget ownership, contextual review actions, account/provider defaults and diagnostics into the canonical product surfaces.
- PAN, expiry and CVV now synchronize through the existing encrypted owner+AAL2 server card vault across approved clients; the former local CVV store remains only as a migration fallback.
- Final code-health work removed phase-only handoff/redesign artifacts and retained only the final 63-image visual evidence set.
- Production recurring data was reconciled to the approved workbook semantics: 11 active + 5 stopped items, with lifetime purchases and canonical Loan duplicates excluded.

### Security & reliability

- Production device-session RLS now requires owner + AAL2 + an active device session, with safe first-request bootstrap.
- Browser/Windows cookie authentication, approved native bearer boundaries, optimistic revisions, finance backups/audit history and card-secret isolation remain enforced.
- Windows packaging continues to keep `CARD_VAULT_KEY` and privileged Supabase credentials out of the distributed application.
- Final integrated validation passed CI, CodeQL, Cross-engine, Performance, Windows Desktop, Windows First Run and Windows Clean Launch gates before production promotion.

### Notes

- Web/production v1.3.0 is live. Windows installer publication is finalized through the controlled `myfinhub-v1.3.0` tag workflow, which verifies main ancestry, package version, installer integrity and the SHA-256 asset pair.

## [1.2.2] - 2026-08-22

### Fixed

- Removed Supabase URL/publishable-key and card-vault-key infrastructure fields from the normal Windows first-run path. The packaged desktop app now owns its public Supabase client configuration and opens directly into the normal sign-in/TOTP flow.
- Kept `CARD_VAULT_KEY` out of the Windows binary/runtime. Desktop PAN/expiry operations use the authenticated owner AAL2 access token against the canonical production `/api/card-secrets` boundary, where encryption remains server-side.
- Replaced the technical provisioning screen with a non-technical recovery surface that supports retry and bounded, redacted copyable startup diagnostics.
- Preserved the v1.2.1 bundled Node/CommonJS startup fix while retaining privileged Supabase-key rejection, loopback-only backend startup and explicit Electron window-load failure handling.
- Added a dedicated clean-install Windows gate that proves the NSIS package launches without runtime Supabase/card-vault environment variables or provisioning files.

### Security & privacy

- Only the Supabase project URL and `sb_publishable_...` key are packaged; neither is a privileged secret. `sb_secret_...`, service-role credentials and the card-vault encryption key remain forbidden from the desktop release boundary.
- Windows card-secret requests continue to require the authenticated owner and AAL2. The desktop proxy is pinned to the canonical HTTPS production origin; RLS/RPC, validation, optimistic revisions and normal server vault controls remain authoritative.
- CVV remains encrypted device-local only and is never proxied or persisted server-side. No finance-data/schema migration, accounting rewrite or destructive history change is introduced.

### Validation

- Fix PR #203 exact head `c8e6e38d3fcfeb5623c04de7286b44795c0ad1a4` passed CI #858, CodeQL #812, Cross-engine/WebKit #141, Performance #135, Windows Desktop #507, Windows First Run #27 and Windows Clean Launch #28, with zero unresolved review threads.
- PR #203 squash-merged to `develop` as `e74db8cd8baaaf2db1b0793925ddf5f443796085`. The release-prep and production-promotion heads are independently revalidated under issue #202 before tag publication.

### Notes

- v1.2.2 is a backward-compatible Windows onboarding/security patch over v1.2.1. Web finance behavior, database state and Android bearer API semantics are unchanged.
- Existing legacy desktop provisioning files are obsolete under the application-owned configuration model and are removed on upgrade; no card-vault key rotation is required.
- The Windows build may remain unsigned for personal use, so Windows can display Unknown publisher / Microsoft Defender SmartScreen; installer integrity remains protected by the controlled GitHub Release source and published SHA-256 checksum.

## [1.2.1] - 2026-08-22

### Fixed

- Fixed the installed Windows desktop backend crash that could occur immediately after valid first-run configuration. The esbuild ESM `server.mjs` bundle now provides a Node `createRequire(import.meta.url)` bridge so Express/CommonJS dependencies can resolve Node built-ins such as `tty` under the bundled Node.js 22 runtime.
- Replaced the generic local-service startup failure with structured stage/error codes and bounded startup diagnostics, preserving the actual backend cause instead of discarding `stderr`.
- Failed desktop startup now returns to the first-run/setup window for correction and retry rather than forcing an opaque quit/reinstall loop.
- Added a real HTTPS Supabase URL/publishable-key preflight before first-run configuration is persisted.
- Hardened Windows CI so a live Electron process is no longer sufficient: both unpacked and installed package smoke require the bundled `node.exe → server.mjs --serve-dist` backend to be running.

### Security & privacy

- Copyable startup diagnostics redact Supabase keys, bearer/JWT values and card-vault key material and remain bounded/in-memory; post-readiness runtime detail is intentionally omitted from copyable failure diagnostics.
- Electron renderer sandboxing, context isolation, loopback-only backend binding, HttpOnly-cookie/same-origin desktop session behavior, owner+AAL2 authorization, Supabase RLS/RPC, optimistic revisions and card-vault boundaries remain unchanged.
- No finance-data/schema migration, accounting rewrite or new runtime secret is introduced.

### Validation

- Fix PR #215 final head `a84120333e326648fff6d48775eecdafed9ba748` passed CI #839, CodeQL #793, Cross-engine/WebKit #126 and Performance #120 with zero unresolved review threads.
- Windows First Run #10 passed a real NSIS install → persisted first-run configuration → Electron safeStorage/Windows DPAPI → live packaged backend → uninstall path without runtime Supabase/card-vault environment injection.
- Windows Desktop #489 passed strengthened unpacked and installed launch checks that require the real packaged backend, plus NSIS install/launch/uninstall, checksum and evidence upload.
- The integrated v1.2.1 release-prep tree is independently revalidated under release tracker #206 before production promotion; implementation-branch results are supporting evidence only.

### Notes

- v1.2.1 is a backward-compatible Windows reliability/security-diagnostics patch over v1.2.0. Web finance behavior, database state and Android bearer API semantics are unchanged.
- Existing v1.2.0 desktop configuration can be reused; the patch does not require a new Supabase project or a card-vault-key rotation.
- The Windows build may remain unsigned for personal use, so Windows can display Unknown publisher / Microsoft Defender SmartScreen; installer integrity remains protected by the controlled release source and published SHA-256 checksum.

## [1.2.0] - 2026-08-22

### Added

- Added explicit category management with normalized Greek/whitespace/case duplicate handling, validated Save actions, dirty/saved feedback and safer vehicle subcategory defaults.
- Added clickable MyFinHub brand/home affordances for sidebar and mobile navigation while preserving the existing routing model and responsive behavior.
- Added a device-local receipt inbox for JPG/PNG camera or file capture. Pending drafts persist in IndexedDB across reload, app close and logout until explicitly handled or deleted.
- Added local-only Greek/English receipt OCR with Tesseract.js 7, pinned `ell`/`eng` data and self-hosted worker/WASM/language assets. OCR is lazy-loaded, bounded and runs without a cloud OCR/LLM/VLM provider.
- Added deterministic receipt proposal parsing for merchant, date, total, currency and conservative existing-category suggestions, handing reviewed values to the existing Quick Entry flow rather than creating a second transaction engine.
- Added an explicitly scoped native bearer authentication contract for the separate Android client on approved finance/card-secret endpoints, using Supabase owner `aal2` access JWTs.

### Changed

- Category editors now use explicit persistence instead of silent blur/timer autosave and reject invalid/empty trees without overwriting the last saved configuration.
- Receipt capture is durable before OCR: OCR may be cancelled or retried later, while normal Quick Entry `Καταχώριση` remains the only transaction creation action and deletes a handled draft only after successful normal submit.
- Non-EUR receipt detection warns and prevents silent EUR amount prefill; MyFinHub accounting remains EUR-only.
- Browser and Windows cookie sessions remain the default session model. Native bearer mode is disabled by default and must be explicitly enabled by an approved route.

### Security & privacy

- Browser/Windows HttpOnly-cookie authentication, same-origin mutation checks, owner UID, mandatory TOTP/AAL2, PostgreSQL RLS/RPC, optimistic revisions, validation, backups and audit behavior remain intact.
- Explicit bearer credentials fail closed and cannot fall back to ambient cookies after rejection. Bearer mutations may omit browser Origin metadata only after bearer authentication succeeds; this does not relax CORS.
- No service-role or Supabase secret credential is introduced into browser, desktop or Android runtime code.
- Receipt images and pending receipt metadata remain device-local IndexedDB state. Raw OCR text is transient and receipt images/raw OCR never enter FinanceData, Supabase, normal backups, Change History or application logs.
- PAN/expiry remain in the existing owner+AAL2 encrypted card vault. CVV remains encrypted device-local only and is forbidden from server persistence.
- No database/schema migration, destructive finance-data rewrite or accounting-model change is introduced by this release.

### Validation

- Navigation/category PR #194 passed exact-head CI #791 with **52 test files / 252 tests**, Primary-Chromium rendered QA, CodeQL #745, Cross-engine/WebKit #84, Performance #78 and Windows Desktop #443, with zero unresolved review threads.
- Native bearer PR #197 passed exact-head CI #801, CodeQL #755, Cross-engine/WebKit #93, Performance #87 and Windows Desktop #453, followed by an exact-diff security review with zero unresolved threads.
- Local receipt OCR PR #195 passed exact-head CI with **56 test files / 267 tests**, dedicated Primary-Chromium receipt lifecycle QA, zero external HTTP requests during OCR recognition, CodeQL, Cross-engine/WebKit, Performance and Windows Desktop validation, with clean review threads.
- The integrated v1.2.0 release head is revalidated independently through issue #199 and its release PR; feature-branch evidence is supporting evidence, not a substitute for final-head gates.

### Notes

- v1.2.0 is a backward-compatible feature release over v1.1.0.
- The Android application remains a separate repository/client. This release supplies the MyFinHub backend authentication contract it requires; it does not move Android application code into this repository.
- Hands-on testing with representative real receipts is outside GitHub engineering tracking and is not a release gate. Reproducible defects discovered during normal use should be filed as focused fixes.
- The Windows build may remain unsigned for personal use, so Windows can display Unknown publisher / Microsoft Defender SmartScreen; installer integrity remains protected by the controlled release source and published SHA-256 checksum.

## [1.1.0] - 2026-08-22

### Added

- Added the broader MyFinHub workspace capability set now integrated on `develop`: first-class internal transfers, split transactions, scheduled transactions, deterministic 30/60/90-day cash-flow forecasting, monthly category budgets, deterministic transaction rules, the **Needs Attention** action center and context-aware Quick Entry.
- Added the restructured Reports/Analytics experience with comparative KPIs, cash-flow/trend views, commitment and credit-pressure indicators, category momentum, responsive drill-downs and a shared deterministic finance-state source of truth.
- Added privacy-safe unified search and Command Palette support across the application without indexing or exposing card secrets/private finance text outside the intended UI boundary.
- Added normalized payment flows across credit cards, loans/installments and recurring obligations so source account, target obligation and result semantics remain consistent while preserving existing accounting rules.
- Added one coherent application-wide keyboard-shortcut system with platform-aware hints: Search/Command Palette (`Ctrl K` / `⌘ K`), Quick Entry (`Ctrl Shift Space` / `⌘ ⇧ Space`), Undo (`Ctrl Z` / `⌘ Z`), Redo (`Ctrl Y` / `⌘ ⇧ Z`, with `Ctrl Shift Z` compatibility) and Escape for the topmost dismissible modal.
- Added a responsive **Keyboard Shortcuts** reference section in Settings and shortcut hints on the relevant controls/tooltips.
- Added privacy-safe session Change History tied to the existing Undo/Redo state stacks, including useful entity/field context and bounded `previous → new` values where safe.

### Changed

- Hardened application-wide UI/UX, accessibility, responsive behavior, modal/focus management, sorting, readability, owned controls and user-facing copy across desktop and narrow/mobile layouts.
- Refined the MyFinHub light/dark visual treatment across browser/PWA/Windows surfaces while preserving the authentic historical wallet/`R` application mark and all compatibility-critical persistence/protocol identifiers.
- Locked the Dashboard semantic/read order to **Μετρητά → Μισθοδοσία → Αποταμίευση → λοιπά υπόλοιπα → εκκρεμή/actionable → Quick Entry → analytics/rest**.
- Expanded route-shaped loading skeletons into high-fidelity compositions for Dashboard, Transactions, Review, Savings, Cards, Credit, Loans, Lending, Recurring, Planning, Attention, Reports and Settings, including representative controls/cards/lists/charts/forms and responsive/reduced-motion behavior.
- Improved skeleton-to-content stability with all-route desktop/mobile loading-overflow and CLS regression auditing while retaining the existing performance threshold.
- Upgraded Change History from generic labels to concise product copy covering additions, edits, deletions, transfers, scheduled items, balances/reconciliation, budgets, rules, cards, loans/installments, recurring items, settings and review/attention decisions.
- Undo and Redo history entries now identify the affected safe change instead of recording only a generic action, without replacing the underlying persistence/state-stack model.
- Removed duplicate legacy `Ctrl/Cmd+K` shortcut listeners so the shared shortcut hook is the single app-wide production authority, with editable-field, modal, repeat/default-prevented and event-propagation guards.

### Security & privacy

- Change History deliberately excludes PAN, expiry secrets, CVV/CVC, vault references, cardholder/private card values, transaction notes/descriptions, custom account names and arbitrary private free-text.
- Existing owner-only authentication, mandatory TOTP AAL2, same-origin mutation protection, PostgreSQL RLS, optimistic revisions, payment-card secret isolation and backup boundaries remain unchanged by this release.
- PAN/expiry continue to use the owner+AAL2 encrypted server card vault; CVV remains encrypted device-local only and is not accepted by server persistence boundaries.
- No destructive finance-data migration, accounting rewrite, alternate login path or new service-role/runtime secret requirement was introduced.

### Validation

- The final v1.1.0 implementation head `7401eb0d4a274e2d367fe0c67ee91f77ca07ca09` passed the complete application/API check path with **51/51 test files and 247/247 tests**, production build and bundle budgets, and app/API dependency audits with zero reported vulnerabilities.
- Primary-Chromium rendered QA passed in CI #782, including keyboard-only shortcut flows, editable/modal conflict handling, Change History privacy assertions, mobile containment and ledger reconciliation; the run published 86 browser-evidence files.
- CodeQL #736, Cross-engine/WebKit #79 and Performance/loading-shift #74 passed on the same exact implementation head.
- Windows Desktop #435 passed the packaged executable smoke, interactive NSIS build, fresh install/launch/uninstall flow, installer/update-channel checksum verification and evidence artifact upload.
- Release-readiness automation continues to cover real Windows installed-package identity, executable/shortcut/uninstall behavior, browser/PWA identity, reduced-motion/loading boundaries and the controlled desktop update channel.

### Notes

- v1.1.0 is a backward-compatible feature release over v1.0.2. It preserves finance/accounting semantics, authentication/security boundaries and existing stored data while substantially expanding planning, reporting and interaction quality.
- Receipt OCR is intentionally **not** part of v1.1.0; the future ephemeral OCR proposal is tracked separately in issue #188.
- The Windows build may remain unsigned for personal use, so Windows can display Unknown publisher / Microsoft Defender SmartScreen; installer integrity remains protected by the controlled release source and published SHA-256 checksum.

## [1.0.2] - 2026-08-20

### Fixed

- Restored the user-supplied Cards v15 prototype as the visual and interaction contract for the Cards workspace instead of redesigning card geometry, bank stacking, icons or core interactions.
- Removed the effective per-bank card cap so any number of active cards can coexist under the same bank.
- Archive/restore now preserves the same card identity and recoverable secret state: PAN/expiry remain in the encrypted server vault and same-device CVV remains in the encrypted local vault instead of being deleted on archive.
- Multiple active credit cards can now coexist with independent per-card limits, debt, available balance, purchases, repayments and history.
- Legacy credit events created before card IDs existed remain financially readable through deterministic backward-compatible attribution; production history is not destructively rewritten.

### Security

- CVV/CVC remains rejected by every server request and persistence boundary and is never written to FinanceData, Supabase, backups, logs or analytics.
- PAN/expiry continue to use the owner + AAL2 encrypted card vault with explicit deletion support.

### Validation

- Added regression coverage for 3+ cards under one bank, multiple active credit identities, per-card credit debt/limits, legacy event attribution and card-state validation.
- The feature branch passed application/API checks, 136 unit/server tests, rendered frontend QA, CodeQL and the real Windows package gate including packaged `MyFinHub.exe` smoke, interactive NSIS Setup and SHA-256 verification.

### Notes

- v1.0.2 changes card persistence/functionality while preserving the supplied Cards presentation contract. The only conditional credit-page UI addition is a selector when more than one credit card exists, because a target card must be chosen for per-card debt and transactions.
- The Windows build remains unsigned for personal use, so Windows may display Unknown publisher / Microsoft Defender SmartScreen.

## [1.0.1] - 2026-08-20

### Changed

- Restored the authentic original wallet/`R` application mark from pre-rebrand repository history across browser, PWA, setup and Windows packaging assets.
- Replaced the repository README with an application-style landing page containing a prominent Windows download, release links, checksum access, installation instructions and user-facing feature overview.
- Added this maintained changelog and documented the provenance of the authentic application artwork.

### Notes

- v1.0.1 is a branding/documentation patch over v1.0.0; finance data, database schema and authentication boundaries are unchanged.
- The Windows build remains unsigned for personal use, so Windows may display Unknown publisher / Microsoft Defender SmartScreen.

## [1.0.0] - 2026-08-19

### Added

- First controlled MyFinHub Windows desktop release.
- Interactive NSIS installer producing `MyFinHub-Setup-1.0.0-x64.exe`.
- Standalone `MyFinHub.exe` Electron host with bundled Node.js runtime and hidden local Express backend.
- First-run desktop configuration flow for Supabase connectivity and optional card-vault key import.
- Controlled in-app desktop updater backed by GitHub Releases with exact installer/checksum asset matching and SHA-256 verification.
- Shared Cards/Credit identity, credit-card workspace, loans/installments flows and recurring finance integration.
- MyFinHub visible product naming across the web/PWA and Windows desktop surfaces while retaining compatibility-critical legacy persistence/protocol identifiers.

### Security

- Owner-only finance access remains protected by Supabase Auth, mandatory TOTP MFA/AAL2 checks and PostgreSQL RLS.
- PAN/expiry remain in the ciphertext-only card vault; CVV remains device-local.
- Windows release validation includes packaged executable startup/backend smoke, NSIS Setup build and installer checksum verification.

### Notes

- v1.0.0 is an unsigned personal-use Windows build. Windows may display Unknown publisher / Microsoft Defender SmartScreen.

[Unreleased]: https://github.com/MariosGiannakaras/MyFinHub/compare/myfinhub-v1.4.0...develop
[1.4.0]: https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.4.0
[1.3.0]: https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.3.0
[1.2.2]: https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.2.2
[1.2.1]: https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.2.1
[1.2.0]: https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.2.0
[1.1.0]: https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.1.0
[1.0.2]: https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.0.2
[1.0.1]: https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.0.1
[1.0.0]: https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.0.0
