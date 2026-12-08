# MyFinHub status

## Current workstream index — repository-first (2026-12-08)

This index identifies canonical documents, not a second decision ledger or duplicate roadmap. Use the active branch's newest checkpoint and actual live GitHub/production evidence for current status. The latest owner instruction supersedes all historical statements that #266 must remain open: its active rules move into AGENTS.md. The documentation-only migration #703 is integrated into develop, postmerge CI 47874542063 passed, and #266 is closed as superseded. The v1.7.6 release review remains accepted but operationally blocked. Preserve all historical issue/PR links as provenance.

| Area | Canonical repository source | Issue disposition |
| --- | --- | --- |
| Execution, branch/PR rules, release closeout and file-first tracking | [AGENTS.md](AGENTS.md), [discovery pointer](PROJECT_RULES.md) | Durable owner/product decisions migrated from historical #266 into AGENTS.md; no permanent rules issue. #266 closed as superseded; its discussion history is retained. |
| Original whole-app remediation and outstanding product choices | [Roadmap](docs/audits/WHOLE_APP_REMEDIATION_649_PLAN.md), [dispositions](docs/audits/WHOLE_APP_PHASE1_132_DISPOSITIONS_649.md), [historical implementation record](docs/audits/ISSUE_649_BULK_IMPLEMENTATION_STATUS.md) | [#649](https://github.com/MariosGiannakaras/MyFinHub/issues/649) remains open while genuine original items or the follow-up are unresolved; acceptance 129/132 unchanged. |
| Current finance-semantics milestone and release | [M1–M6 canonical checklist and checkpoint](docs/audits/ISSUE_649_REAL_DATA_SEMANTICS_STATUS.md), CHANGELOG.md | Same #649; [release #702](https://github.com/MariosGiannakaras/MyFinHub/pull/702). No additional issue. |
| Real-data onboarding, hosted recovery and authenticated acceptance | Operational checklist below, [PostgreSQL/Storage recovery runbook](docs/ISOLATED_POSTGRES_STORAGE_RECOVERY.md), [desktop backup contract](docs/DESKTOP_BACKUP_AND_RECOVERY.md) | [#616](https://github.com/MariosGiannakaras/MyFinHub/issues/616) remains open for genuine owner/operational work, not as the only source of requirements. |
| Dependency/runtime maintenance | Exact package manifests/lockfiles, [dependency health workflow](.github/workflows/dependency-health.yml), [audit script](scripts/dependency-health.mjs), CI and established compatibility rules in AGENTS.md | [#655](https://github.com/MariosGiannakaras/MyFinHub/issues/655) is an automated attention notification; it is not permanent documentation. The workflow publishes a report artifact/summary, closes the notification on a clean run and reopens/updates it on findings. Do not copy changing package versions into a permanent rule or manually claim a stale report resolved. |
| Android parity | [Native API contract](docs/ANDROID_NATIVE_API.md); [Android #638](https://github.com/MariosGiannakaras/MyFinHub-Android-App/issues/638), [#639](https://github.com/MariosGiannakaras/MyFinHub-Android-App/pull/639) | Separate repository/workstream. M4b is integrated but unreleased; verify native compatibility before activation. Preserve independent ownership. |

## Operational acceptance checklist — #616

Current scope distilled from #616 and its latest 2026-12-07 onboarding checkpoints; historical discussion and private source material stay out of Git. The earlier test-only-data assumption and release-specific recovery waiver are no longer a safe current premise.

- [ ] Reconcile the latest actual production revision and any intervening changes before onboarding; preserve accepted settings, accounts, taxonomy, automation rules and source/history provenance. Verify the intended import candidate via canonical validators and exact-cent reconciliation, with source ambiguity explicitly retained. Do not use prior source matches to claim all classifications are correct. No private workbook, import JSON, amounts, personal names, credentials or vault data in the repository.
- [ ] Verify owner-authenticated AAL2 activation and rendered owner journeys, including import receipt/revision, relevant account balances, historical/monthly and current-period semantics, recurring/obligation/receivable baselines and backup behavior. Any replacement/import must use the authorized revisioned workflow with explicit applicable approval, pre-import backup and actual read-back; never impersonate a session or infer approval for a new reset/re-import. Do not restore obsolete disposed test backups.
- [ ] Verify fresh desired Windows local backup configuration, checksum and recovery evidence. Local FinanceData snapshots do not establish full hosted PostgreSQL+Storage recovery.
- [ ] Before production-changing migrations, obtain and verify the applicable protected consistent PostgreSQL + Storage checkpoint and independent restore evidence under the [existing runbook](docs/ISOLATED_POSTGRES_STORAGE_RECOVERY.md), or reconcile an explicit applicable owner disposition without claiming an unperformed restore. Secure credentials/keys and private archives outside Git/logs; never use the Android staging project or overwrite production for rehearsal. Earlier release-specific waivers do not carry over automatically. Disposable Real Stack evidence and metadata-only checks are not hosted recovery. This is a genuine operational release gate, not missing application implementation.

Latest historical provenance: [onboarding candidate and verification boundaries](https://github.com/MariosGiannakaras/MyFinHub/issues/616#issuecomment-7476322261), [corrected import and intentional test-data disposal](https://github.com/MariosGiannakaras/MyFinHub/issues/616#issuecomment-7476735443), [source reconciliation and outstanding semantic uncertainty](https://github.com/MariosGiannakaras/MyFinHub/issues/616#issuecomment-7477419453). No new authenticated journey, import, full hosted backup/restore or production mutation is claimed by this documentation transfer. Keep #616 open until actual outstanding operational work is resolved or explicitly superseded; update this checklist rather than accumulating new requirements solely in comments.

## Current finance-semantics integration — 2026-12-08

**Implementations 6/6 · Sub-implementations 12/12 completed** (whole #649 follow-up checklist). M4b, M6a and M6b accepted for the repository scope; this documentation records completed protected integration and postmerge validation, not production activation. [PR #704](https://github.com/MariosGiannakaras/MyFinHub/pull/704) squash-merged into develop `34750c56eec2486fa3e2d832da92930e2887ca0e`. Accepted review CI 47940870428, direct CodeQL 47937515197, Real Stack 47940870319 SUCCESS; exact identical Git tree verified. [Postmerge CI 47944589885](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47944589885) SUCCESS: all eight required jobs, 2800/2800 tests, 1048 focused Chromium captures with no retries/fallback, disposable finance proofs and zero root/API audit vulnerabilities. See the [authoritative detailed checklist](docs/audits/ISSUE_649_REAL_DATA_SEMANTICS_STATUS.md) and [integration evidence #649](https://github.com/MariosGiannakaras/MyFinHub/issues/649#issuecomment-7499462606). No application/DB/release changes in this documentation reconciliation.

The repository implements the explicit external-loan allocation and dated principal-evidence contract, with unknown history preserved. Do not activate the new `loan_payment` write contract or migration `20261207110000_guard_noncard_loan_payments.sql` before compatible native read/write acceptance or an explicitly approved safe compatibility strategy, and the applicable hosted recovery/release gates. Keep the earlier #702 release frozen. Original #649 roadmap acceptance 129/132 remains separate: I01.05 privacy scope, I05.02 same-day per-event balances, I11.02 past-cycle forecast policy require actual owner decisions; retain existing behavior. #616 remains operationally open. #704's merged branch is already absent from the live branch inventory.

## Current dependency-maintenance batch — #655 (2026-12-08)

**Implementations 2/2 · Sub-implementations 2/2** prepared in this bounded source batch; protected review and integration pending. The completed finance follow-up remains 6/6 · 12/12. Baseline develop `168ab0af5352d7d608475691470f287903d49b44` includes #704 and the merged documentation-only #708; #708 exact review CI 48004923392/direct CodeQL 48004923351 passed, tree identity verified, and its push-event CI 48020608203 was in progress at preparation. Do not merge this maintenance candidate before verifying baseline and exact candidate checks.

- [x] D1 / D1a: reconcile #705's exact SHA-pinned actions/setup-node 7.2.0 update across the 15 existing workflow files. No permission, event, job, condition, threshold, or cache configuration changes.
- [x] D2 / D2a: reconcile #707's exact Electron 43.9.1 manifest/lock pair; preserve root linked-app dependencies, version, Electron major, builder, installer identity and desktop audit policy.

Both bot deltas were reviewed and do not overlap paths changed from their old base to this baseline. Transfer their existing blobs into one integration candidate rather than merge stale PRs. Exact manifest/linked-root dependency metadata and Electron version preflight passed. Existing #705/#707 CI/direct CodeQL successes were on the old base, not proof on this candidate. No local full checkout/npm/Windows execution; required candidate CI, direct CodeQL, Real Stack when triggered, and desktop/package evidence remain necessary. On protected integration verify exact blob equivalence before resolving redundant bot PRs. No runtime application, finance, migration, production, version or Android changes.

**Deferred independently:** #706's root group (lucide-react, recharts, Vite/plugin, concurrently) failed existing release-version-coherence because its linked desktop root metadata stayed stale, and Real Stack's chart raw size was 385.4/380 KiB. Do not include its failing lockfiles or bypass guards; preserve accepted chart version until a measured compatible candidate exists. Reconcile non-chart upgrades with regenerated linked lockfile and relevant regression checks in a later bounded batch. No speculative chart architecture change in this maintenance candidate. #655's Dec 2 report is historical: current accepted root/API audit zero findings, Windows installation ten moderate desktop tooling findings, desktop policy no high/critical. #707 did not remove the ten moderate findings. Keep automated #655 and existing dependency trackers open; never claim all dependencies are vulnerability-free or change frozen #702.

## Frozen v1.7.6 finance-semantics release preparation — 2026-12-07

**Frozen release subset: 4/6 implementations · 9/12 sub-implementations** at the accepted release boundary (not current develop progress). Accepted #701 integrated into develop `444b3b1aa78725adc89784e777862684b8470fe7`; exact review `f211b91` 2780/2780 tests, all required CI/security/Real Stack/Windows and directly inspected visual evidence accepted. [Post-merge CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47824175741) attempt 1 encountered Chromium CDP context-loss infrastructure failure only; failed-jobs-only attempt 2 passed on identical SHA. Release PR #702 initial CI 47843709600 failed one stale recurring-asset migration-ledger source assertion (2779/2780 tests); standalone CodeQL and Real Stack E2E passed, as did all independent Windows/WebKit/performance jobs. Corrected that stale assertion on release `ae7f7a0`; CodeQL 47845603828, Real Stack 47845603913 and CI 47845604005 all completed SUCCESS: 2780/2780 tests, all eight required CI jobs, direct inspection of 18 representative captures; see the detailed finance checkpoint below. The release head stays frozen. Hosted recovery remains unresolved. Documentation/source-guard PR #703 integrated and postmerge CI passed; #266 closed as superseded. Keep #649 and #616 open. No production change. Candidate metadata 1.7.6; latest verified public installer remains 1.7.5. Hosted read-only migration ledger 70/72 exact identities; two additive finance guard migrations pending, no existing rows changed. Detailed authoritative [finance checkpoint](docs/audits/ISSUE_649_REAL_DATA_SEMANTICS_STATUS.md) and [#649 integration record](https://github.com/MariosGiannakaras/MyFinHub/issues/649#issuecomment-7482560640). The frozen release excludes M4b, which was subsequently accepted into develop in #704. Do not fold that later migration or the later implementation into #702. Native parity and actual hosted recovery remain distinct gates. Do not publish or promote before applicable exact-head and hosted verification.

## Historical release and implementation checkpoints

The dated sections below are retained evidence, not startup instructions or current release authorization. Read the current index and live branch/CI state above; do not resume obsolete branches, reapply old migrations or treat historical pending states as current.

## Repository hygiene cleanup — 2026-12-04

**Implementations 1/1 completed · Sub-implementations 3/3 completed** (source/guard status; CI and integration pending).
- [x] Retire superseded one-shot audit tooling after the completed v1.7.5 release.
  - [x] Remove exactly two obsolete `.audit/` trigger files and the branch-only `audit-rendered-review.yml` workflow. Its only trigger was push to the deleted `feat/476-completion-audit-hardening` branch; issue #476 closed 24/24 · 197/197. Active CI and reusable Final Visual QA already replace it.
  - [x] Transfer the two dependent source assertions to the active CI and reusable Final Visual QA: build-before-rendered, OCR prebuild/predev, explicit opt-in before capture/upload, unchanged fail-closed script, and retirement checks. Retain the 216-image/read-only/artifact assertions and all required jobs.
  - [x] Reconcile the stale release closeout paragraph with the verified terminal evidence.

Baseline `develop@fa873392ca1280cdc426129acc06191c99973aea`, identical application/release tree to main `ce74252d17cd3fc2c613ac8ae7822e74d739de3a`. Read-only inventory of 1,395 tracked leaf entries: no generated build/cache/temp files by checked path patterns. Latest hygiene log: 268 cycle-free TS modules, 0 unused-symbol findings, 0 conservative unused-export findings across 267 modules, 861 source files with no trailing whitespace. Keep 216 accepted historical PNGs and manifest, reference/design archive, migrations, sample data and legacy compatibility code. No speculative code deletion or history rewrite. Only active nonpermanent branch/PR #688 retained; four open issues remain intentional (#266/#616/#649/#655). Ruleset reads confirm validate/CodeQL and squash review requirements; neither requires the retired workflow. Historical references to #476 evidence remain valid provenance, not active instructions.

Acceptance: narrow source contract preflight below, then protected Ready CI/CodeQL on exact candidate; inspect all relevant results and merge only if green. No app, financial, auth, database, Android, dependency, active workflow or version change. No new version, installer or tag. Reconcile this cleanup onto main via a bounded protected same-version maintenance promotion after develop acceptance, preserving immutable releases, then verify both trees, post-merge CI and deployment smoke. No local full application checkout available; full execution via CI, not claimed locally.

## v1.7.5 consolidated Web/Windows release — 2026-12-04

**Release:** Web and Windows released from `466ab4730d44e7e29618d1a0bf43c9ddf27c353c` on 2026-12-04. [Main CI 47300224388](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47300224388), [Production Smoke 47300320277](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47300320277) (exact deployed SHA) and [Windows publisher 47308913228](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47308913228) SUCCESS. Owner independently downloaded the [official installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.5/MyFinHub-Setup-1.7.5-x64.exe) and checksum asset in Codespaces: `sha256sum -c` OK, 156,896,619 bytes, [published SHA-256](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.5/MyFinHub-Setup-1.7.5-x64.exe.sha256) `d343698df3e2e972148be2677418a6399a3591cf347fb966aa04858ca1e4ac00`, exactly matching authenticated release metadata. Unsigned (publisher log confirms signing disabled). Version identity follows the exact tag and build log; no independent PE version/signature inspection claimed. [independent verification](https://github.com/MariosGiannakaras/MyFinHub/issues/655#issuecomment-7408780549). [v1.7.5 release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.5). No replacement of published assets; immutable tag points to the exact release commit. All 68 migrations unchanged in the release delta; no hosted database action necessary or performed. Android/#688 unaffected.

**Owner authorization:** standing approval in [#266](https://github.com/MariosGiannakaras/MyFinHub/issues/266) for validated Web/API/Windows releases and necessary non-destructive compatible database work, reflected in AGENTS.md. All mandatory gates remain active; destructive actions, privilege/credential changes and independent Android/product policy remain outside this release.

**Source completion:** desktop-first UI/UX 7/7 implementations · 15/15 sub-implementations; compact Settings 1/1 · 2/2; maintenance 3/4 · 12/13 (Recharts intentionally deferred under unchanged chart budget). Release PR #694 carried accepted develop `a5358cb157371e6c42e58aa6fcfc3e62a7c7c8e4` plus nine bounded metadata/docs files, with 56-path direct production delta. Root/desktop version metadata 1.7.5, seven version fields synchronized in release tree.

**Validation:** [Ready CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47225731894), [direct CodeQL](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47225731924), [isolated Real Stack E2E](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47225731898), [Main CI 47300224388](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47300224388) and [Production Smoke 47300320277](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47300320277) passed; 353 files/2738 tests, 44 patterns/51 guards, required rendered/WebKit/performance/Windows gates and zero Web/API audit vulnerabilities. Direct review of 20 release-candidate captures [recorded in PR acceptance](https://github.com/MariosGiannakaras/MyFinHub/pull/694#issuecomment-7406341224); optional 216-image sweep skipped. Local PostgreSQL/Storage recovery proof is not hosted recovery evidence. Main Dashboard Lighthouse median 68 and LCP 5109ms; extreme mobile 66 and 5100ms within unchanged thresholds. Main JS 527.6/528 KiB and CSS 558.7/560 KiB (soft warning retained). No threshold changes.

**Repository closeout completed:** #695 and #696 merged. [Main CI 47320481742](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47320481742), [develop CI 47320506525](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47320506525) and [Production Smoke 47320575946](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47320575946) SUCCESS. At that checkpoint, main `ce74252d17cd3fc2c613ac8ae7822e74d739de3a` and develop `fa873392ca1280cdc426129acc06191c99973aea` had identical 1,395-entry trees, all eight required jobs and 2,738 tests passed on each branch, official links/version metadata/standing AGENTS authorization synchronized, temporary refs removed, exact deployed SHA confirmed. Immutable v1.7.5 installer/tag unchanged. [Terminal evidence](https://github.com/MariosGiannakaras/MyFinHub/issues/655#issuecomment-7410816763). No pending release gate. #688 and independent #649 product choices / #616 operational onboarding remain open.

## Compact Settings appearance fit — integrated 2026-12-03

[Task plan](docs/tasks/649-settings-appearance-fit.md). **Implementations 1/1 completed · Sub-implementations 2/2 completed.** Exact Ready CI 47178361262 and CodeQL 47178361193 PASS, 11 directly inspected screenshots, all six Greek choice labels contained. Squash merge `a5358cb157371e6c42e58aa6fcfc3e62a7c7c8e4`; [post-merge CI 47188403161](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47188403161) SUCCESS. Task branch deleted. See [terminal acceptance](https://github.com/MariosGiannakaras/MyFinHub/issues/649#issuecomment-7391909838); no remaining blocking implementation or integration work. Existing synthetic theme radio indication limitation and unrelated updater word-wrap documented in #693 acceptance. No Android, auth, finance or schema change.

## Desktop-first UI/UX CSS workstream — integrated 2026-12-03

[Task plan](docs/tasks/649-desktop-css-icon-system.md) and [#691 integration](https://github.com/MariosGiannakaras/MyFinHub/issues/649#issuecomment-7375719863). **Implementations 7/7 completed · Sub-implementations 15/15 completed.** PR #691 exact Ready CI 47073381240 and direct CodeQL 47073381271 passed, direct review of final Dashboard/IBAN evidence accepted. Squash merge `c675ec0147f580d559d36763c5abd27727ad2b99`; [post-merge CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47085334457) passed all eight mandatory jobs, 353 files / 2737 tests, 44 patterns / 51 guards, Web/API audit zero. Main JS 527.6/528 KiB and CSS 558.5/560 KiB (soft warning retained). Workstream complete in develop, not included in v1.7.4. No Android/#688, finance/auth/schema or data changes. Released in v1.7.5; publication and installer integrity verified above.

## Web/API/Windows v1.7.4 released — 2026-12-02

- **Scope:** compact Planning correction #687 and compatible maintenance #689, excluding Android/#688. All 68 migration files unchanged.
- **Release:** Web and Windows released from `d952abf959923c70e5e1d8847900383c99c3dea7` on 2026-12-02. [Main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46893034567), [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46893156327) and [Windows publisher](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46897660385) passed. The [official installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.4/MyFinHub-Setup-1.7.4-x64.exe) is 156,896,893 bytes; owner independently downloaded the published assets in Codespaces and verified the [published SHA-256](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.4/MyFinHub-Setup-1.7.4-x64.exe.sha256) (`ad9efa6adfd76e27ebfd506bce0413b81b3d716dee6105aaaceb3b43483f78d9`) on 2026-12-03. Unsigned (publisher log confirms signing disabled). The publisher performs a separate build, so the earlier package-validation artifact's hash is not the public installer hash. [#655 verification](https://github.com/MariosGiannakaras/MyFinHub/issues/655#issuecomment-7382093303). [v1.7.4 release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.4). No independent public PE metadata inspection claimed; version identity follows exact release tag and build log.
- **Historical reconciliation:** #692 synchronized already released 1.7.4 version metadata while preserving newer develop UI/UX; #691 subsequently released in v1.7.5. Current official links now describe v1.7.5.

## Consolidated Web/API/Windows maintenance — integrated and released

**Implementations 3/4 completed · Sub-implementations 12/13 completed.** The nonsecurity Recharts upgrade remains deferred under the unchanged 380 KiB raw chart budget. Accepted maintenance source, regression guards, dependency compatibility, rendered and Windows evidence in [#655 integration](https://github.com/MariosGiannakaras/MyFinHub/issues/655#issuecomment-7344689560).

- [ ] Web dependency group.
  - [x] Lucide React 1.83.0.
  - [x] ZXing WASM 3.1.8.
  - [x] Node types 24.19.4.
  - [x] React types 19.3.3.
  - [x] Vite 8.4.0.
  - [x] Vitest 5.1.2.
  - [ ] Recharts 3.11.x deferred in #655: #682 (3.11.2) reached 384.4 KiB raw; isolated [3.11.3 candidate](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46860001652) reached 385.4 KiB raw / 108.5 KiB gzip, above the unchanged 380 KiB raw limit. Retain the accepted 3.10.1 lock and chart closure; no budget relaxation or cosmetic split. This is a nonsecurity upgrade, not a blocker to the security batch.
- [x] API dependency group.
  - [x] Node types 24.19.4; reconcile current manifest/lock instead of merging stale #680.
- [x] CI dependency group.
  - [x] Both pinned CodeQL actions v4.39.5; preserve all triggers and required gates.
- [x] Windows dependency group.
  - [x] Electron 43.8.13 from #683; build-chain audit resolution separately verified below.
  - [x] `tar` 8.0.5 scoped override for vulnerable <8.0.2; generated from npm registry.
  - [x] `minimatch` 11.0.10 scoped override for affected >=7 through 11.0.7; existing 3/5 consumers retained; focused advisory-floor regression added.
  - [x] Remove stale http-cache-semantics advisory exception (locked 4.3.0, current audit zero) and fail closed on missing/malformed audit JSON or nonzero process status; add nine executable child-process fixtures.

- **Validation:** [Ready CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46860271841), [direct CodeQL](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46860218353), [isolated Real Stack E2E](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46860271758), [integration CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46876493169) passed. Build-chain tar/minimatch advisories resolved; root/API/desktop audits zero on accepted maintenance head. No audit exemptions or budget relaxation. Recharts 3.11.3 reached 385.4/380 KiB raw; retain 3.10.1.
- **Integration/cleanup:** #689 merged to develop, superseded #680–#683 closed, redundant refs removed. Current #688 independent; preserve its branch. Production v1.7.4 release and public installer verification complete. #655 remains the read-only recurring dependency monitor. #649 three unresolved owner product choices and #616 real-data/recovery remain independent.

## Web and Windows v1.7.3 released — 2026-12-01

- **Web:** [MyFinHub](https://mgfinhub.vercel.app) v1.7.3 deployed from `4d0709fcc4067f0f9ea0640900e9d0c38a802da6`. [Main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46603281900) and [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46603376376) passed on the release commit.
- **Supabase:** the release retains the 68 previously verified migration versions. The release tree adds no schema changes.
- **Windows:** the [official installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.3/MyFinHub-Setup-1.7.3-x64.exe) from the [v1.7.3 release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.3) reports product version 1.7.3. The 157,050,694-byte download independently matched the [published SHA-256 manifest](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.3/MyFinHub-Setup-1.7.3-x64.exe.sha256) at `25bdab9618d16f71e612afb99b3157cd6554dd8068f67300d91686c84568f4e2`. Authenticode status is **NotSigned**. [Windows publisher](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46608915117)
- **Remediation:** [#679](https://github.com/MariosGiannakaras/MyFinHub/pull/679) delivered 2/2 implementations and 2/2 sub-implementations for Planning at 120% zoom and keyboard focus. [#649](https://github.com/MariosGiannakaras/MyFinHub/issues/649) tracks owner decisions and [#616](https://github.com/MariosGiannakaras/MyFinHub/issues/616) tracks real-data onboarding and operational acceptance.

## Web and Windows v1.7.2 released — 2026-11-30

- **Web:** [MyFinHub](https://mgfinhub.vercel.app) v1.7.2 deployed from release commit `e7834c3688e28b7a1000c4129b3865118a0d4e7e`. [Main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46392998634) and [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46393114822) passed. [Vercel deployment](https://vercel.com/mariosgiannakaras-projects/mgfinhub/HfzitcBL4898bKFdvQbBbXCUrH38)
- **Supabase:** all 68 hosted migration versions match the release tree. This patch required no schema changes.
- **Windows:** [official installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.2/MyFinHub-Setup-1.7.2-x64.exe) from the immutable [v1.7.2 release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.2). The 157,050,533-byte download reports product version 1.7.2 and independently matches the [published SHA-256 manifest](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.2/MyFinHub-Setup-1.7.2-x64.exe.sha256) at `f25b6497ea21a61788a01255fe28fb99469d100f4483e0fca77d549b19f6517a`. Authenticode status is **NotSigned**. Windows may display Unknown publisher or SmartScreen. [Windows publisher](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46396284568)
- **Audit:** 3/3 implementations and 11/11 sub-implementations delivered through [#674](https://github.com/MariosGiannakaras/MyFinHub/pull/674). The original roadmap decisions and operational acceptance are tracked in [#649](https://github.com/MariosGiannakaras/MyFinHub/issues/649) and [#616](https://github.com/MariosGiannakaras/MyFinHub/issues/616).

## Web and Windows v1.7.1 released — 2026-11-29

- **Web:** [MyFinHub](https://mgfinhub.vercel.app) v1.7.1 deployed via Vercel from release commit ba794c6292074eb47898b77c43bae7d105f12ee7. [Main CI](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46263651657) and [Production Smoke](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46263707592) passed on that SHA.
- **Supabase:** all 68 migration versions match the release tree and hosted aggregate integrity checks passed. The owner waived the new hosted backup and restore rehearsal for this test-data release. [Hosted verification](https://github.com/MariosGiannakaras/MyFinHub/pull/645#issuecomment-7256000112) · [Owner authorization](https://github.com/MariosGiannakaras/MyFinHub/pull/645#issuecomment-7255956973)
- **Windows:** GitHub's immutable [v1.7.1 release](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.1) points to the Web release commit. [Installer](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.1/MyFinHub-Setup-1.7.1-x64.exe) and [SHA-256 manifest](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.1/MyFinHub-Setup-1.7.1-x64.exe.sha256) were downloaded and verified independently after the [Windows publisher](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/46265332669) passed. Installer size 157,050,138 bytes. SHA-256 0d286b16ef01eaf27c2407cb1ccb0cc21f1b7d3bae97a23622fcf9d48c9ca619. Authenticode status is **NotSigned**. Windows may display Unknown publisher or SmartScreen.
- **Roadmap:** source implementation 18/23 categories and 126/132 entries. Original acceptance 20/23 categories and 129/132 entries (97.7%). [#649](https://github.com/MariosGiannakaras/MyFinHub/issues/649) tracks three unresolved product decisions. [#616](https://github.com/MariosGiannakaras/MyFinHub/issues/616) tracks real-data onboarding and operational acceptance.

## Production Web + Windows release confirmed — 2026-10-28 (v1.7.0)

- **Web production:** [MyFinHub](https://mgfinhub.vercel.app) v1.7.0 at `main@78325762d564d0aa04cc576d04e1f22b5c8d2871`; the Git tree matches validated `develop` tree `65bc4414bac291fdf24f7b225fd498dee018ef89`. Vercel production deployment `dpl_9wHq8RvDY4gWaAcBYE3KuShdFUHR` **READY** with exact Git SHA. [Post-merge main CI #40747087720](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40747087720) and [Production Smoke #40747517708](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40747517708) **SUCCESS**.
- **Windows publication:** Official immutable [GitHub Desktop Release `myfinhub-v1.7.0`](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.7.0) published 2026-10-28 from the same main SHA. [Release publisher #40751293666](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40751293666) Windows installed package validation and release publish jobs **SUCCESS**; official [MyFinHub-Setup-1.7.0-x64.exe](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.0/MyFinHub-Setup-1.7.0-x64.exe) is 156,806,181 bytes, with [published SHA-256 manifest](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.7.0/MyFinHub-Setup-1.7.0-x64.exe.sha256). The workflow generated the manifest from its built installer and verified the accepted 50–350 MB size, but no independent re-download-and-hash verification is claimed. The personal-use Windows build is **unsigned** (confirmed in publisher logs); Unknown publisher/SmartScreen may appear.
- **Released contract and explicit residual risks:** New Web/API Card Vault writes require 16-digit PAN, optional three-digit CVV and valid unexpired expiry, while legacy encrypted reads remain non-destructive. The owner accepted independent Android compatibility correction (Android #155); unsupported older native writes and local-to-server vault migrations may fail or only partially sync. Do not enable the global shared owner PIN before Android ticket support #345 or explicit acceptance. The owner specifically deferred full isolated PostgreSQL+Storage restore proof for v1.7.0; no such restore test is counted PASS.
- **Implementation:** Release [#637](https://github.com/MariosGiannakaras/MyFinHub/issues/637) **Implementations 5/5 completed · Sub-implementations 10/10 completed**. No new Supabase migration, production history rewrite, Android code change or destructive data operation in v1.7.0. Historical v1.6.0 status below is retained as a record.
- **Post-release patch planned, NOT YET DEPLOYED:** Windows v1.7.0 owner evidence showed missing auth error text. Deep source audit also found the desktop HTTP loopback Origin mismatch. Both were corrected and regression-tested in [PR #642](https://github.com/MariosGiannakaras/MyFinHub/pull/642), **squash-merged into develop** after full CI and direct 216-screenshot inspection (not in immutable v1.7.0 installer). [Draft PR #644](https://github.com/MariosGiannakaras/MyFinHub/pull/644) stages root/desktop **v1.7.1** versions with accepted auth code, but **has not merged into main, deployed, been tagged or published**. Next gates: exact review-head CI/Windows/visual, deliberate production approval and risk decision on full DB+Storage restore proof (prior owner waiver applies only to v1.7.0), Vercel READY/Smoke, then new immutable Windows tag/EXE/SHA-256. This does not prove personal Windows login is already successful.

## Production Web + Windows release confirmed — 2026-10-25 (v1.6.0)

- **Web production:** [MyFinHub](https://mgfinhub.vercel.app) v1.6.0, validated `main@e4ef4123c51826b9f58bc3c17e2ae299dc13e2ab`, Vercel deployment `dpl_3AAtJHYJSwC74hxMtGahLMGTSKAR` **READY**, SHA verified and [Production Smoke #40182089518](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40182089518) **SUCCESS**. Final exact-head [main CI #40182012538](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40182012538) **all required SUCCESS**; source/release strict CI #40145883849 PASS.
- **Production schema:** six forward-only migration files applied atomically with their original Git filenames/versions; migration ledger 58 rows through `20261024160000`. Postmigration finance revision 465, 39 history points, 50 in-app backups, 41 Storage objects and 11 devices preserved. Zero globally configured PINs and zero unlock tickets.
- **Release risk acceptance:** owner explicitly authorized deployment without verified independent full PostgreSQL/Storage restore backup. This is a waiver, **not** a successful restore test. Android native bearer PIN support is separately tracked at [Android #345](https://github.com/MariosGiannakaras/MyFinHub-Android-App/issues/345); user directed its implementation to Android owners. Do not activate shared global PIN until client is compatible if preserving old Android finance access.
- **Windows publication:** [official immutable GitHub Desktop Release `myfinhub-v1.6.0`](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.6.0) published 2026-10-25 from the same `main@e4ef4123c51826b9f58bc3c17e2ae299dc13e2ab`. [Windows Desktop Release run #40201433817](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40201433817) validation and publisher jobs **SUCCESS**; the official `MyFinHub-Setup-1.6.0-x64.exe` is 156,806,138 bytes, SHA-256 `02036ab10dc0be86b9f0d02aaf90098b648cf9c1e1f2aef019802e6997881ab9`, and its separately published `.sha256` manifest is available. Windows build is **unsigned** (publisher logs confirm missing signing certificate), so SmartScreen may warn. Previous v1.5.0 release/assets remain intact; download the v1.6.0 installer from the controlled Release rather than an older temporary CI artifact.
- **Accepted source implementation counters:** PIN **2/2 · 9/9**, desktop backups **4/4 · 8/8**, Undo/Redo QA **1/1 · 2/2**. Open #617 activation of owner-approved 20/6 taxonomy still requires the actual authenticated owner+AAL2 application flow; do not write finance data via admin SQL. Historical predeployment sections below are retained for provenance and superseded by this production checkpoint.

## Integrated PIN + Windows backup release-source checkpoint — 2026-10-25 (NOT DEPLOYED)

- Protected `develop@de005ac42e4e866954e6c3da0ec7f847a00cfe97` contains merged PIN [#622](https://github.com/MariosGiannakaras/MyFinHub/pull/622) and verified Windows backup [#620](https://github.com/MariosGiannakaras/MyFinHub/pull/620). Feature #621 **Implementations 2/2 · Sub-implementations 9/9**; backup #619 **Implementations 4/4 · Sub-implementations 8/8** completed. Backup exact-head required CI [#40134440300](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40134440300) SUCCESS, and native Desktop/tablet/mobile Light/Dark screenshot artifact directly inspected. Postmerge `develop` CI [#40136806487](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40136806487) running when this release candidate was reconciled; confirm its exact final result before review/promotion.
- The prepared v1.6.0 release branch preserves the full accepted `develop` source and production ancestry with version-only package metadata. New **six** pending ordered migrations include device nicknames and shared owner app PIN RLS. **Do not deploy** until an independently verified full current recoverable Production PostgreSQL/Storage checkpoint and Android client shared-PIN bearer ticket compatibility are established, followed by exact-head release CI and postrelease smoke. Older v1.5.0 binaries/links remain published; no release or production migration occurred during this source preparation.

## Consolidated v1.6.0 preparation — **NOT YET RELEASED** (2026-10-24)

> Current reconciliation checkpoint: owner-approved semantic user journeys #616 merged via [PR #618](https://github.com/MariosGiannakaras/MyFinHub/pull/618) into `develop@c238a9d6537a0b8a4ddea3b6b22e42392c46f4c8` after [Ready strict CI #40071928581](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40071928581), independent CodeQL #40071752562 and Real Stack #40071752560 all SUCCESS. Directly inspected responsive recurring/command, savings, reports, backup and transactions rendered evidence. **Develop postmerge full CI #40073640592 is pending**; v1.6.0 release-head checks must be rerun on this newly reconciled candidate. No main deployment, production migrations, public Windows distribution or live 20/6 taxonomy activation is authorized or completed.

- **Implementations 5/5 completed for #616** (no explicit sub-implementation denominator); prior #588 **Implementations 12/12 · Sub-implementations 24/24 completed**; taxonomy source #601 **4/4 · 8/8**, production activation #617 remains unperformed.

- **Current public production remains v1.5.0** at `main@5343f0eddaee2641269d3b68b1763ab3cb51cfdc` and [mgfinhub.vercel.app](https://mgfinhub.vercel.app). The v1.5.0 published Windows installer/tag/checksum are immutable and untouched.
- **Release candidate** is the reconciled v1.6.0 branch reconciled with the reviewed finance source `develop@a177b92fdbecacf09dee093a04bd7c3b4bdeb382` with both develop/main ancestry. Pending release PR complete required gates; **no Production promotion, database migration, new installer, tag, or Card Vault key change has occurred**.
- Completed #588 advanced finance roadmap **12/12 implementations · 24/24 sub-implementations**, code-level taxonomy #601 **4/4 · 8/8**; actual database still 18/6 and requires owner-AAL2 post-release activation. Four additive migrations are pending with backup/health checks before any write; details in `docs/CONSOLIDATED_RELEASE_20261023.md`.
- Source check: audited #614 [full Unified required CI #40012917908 attempt 2](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/40012917908) **SUCCESS**; code merged to `develop@a177b92fdbecacf09dee093a04bd7c3b4bdeb382`. Its postmerge CI #40015926377 is an independent gate. This reconciled v1.6.0 release head must pass its own new full exact-head CI and rendered inspection before any promotion.

---


## Current production — v1.5.0 Web + Windows stable

- **Release source:** `main@0b4e20560908d2378e88ab8746d0bfd9a00e7e01`; Git tree `abcedfc2a65fd4b667a1a636bb2946625dcf9cdc` byte-identical to tested PR #564 head `83aaf59e`, merged via GitHub's mandatory squash policy.
- **Web:** Vercel production `dpl_FAJm6XCfPR8rKM4XRjYR17ZW8wvp` READY and aliased to `mgfinhub.vercel.app`, exact commit SHA verified. Event-driven Production Smoke [#38527362224](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/38527362224) SUCCESS with deployed SHA, health/security/auth/404/no-cache/region contracts.
- **Source security/QA:** release Ready head validated by CI #38525358313 (1,298 tests; 615 rendered screenshots; 0 high audit vulnerabilities), CodeQL #38525358527, Real Stack #38525358374, WebKit #38525358435, Lighthouse #38525358416, Windows Desktop #38525358692, First Run #38525358369 and Clean Launch #38525358476. Actual desktop/tablet/mobile evidence manually inspected; Reports large-data readiness 2,820 ms vs unchanged 5,000 ms limit.
- **Supabase:** production project `ahsukppxwaiagampsuzb` ACTIVE_HEALTHY, 52/52 exact source-versioned forward-only migrations through `20261010145500`, owner/TOTP AAL2 and RLS/Storage/guarded card-vault RPC boundaries validated. No finance history rewrite or destructive database operation. Existing Free-plan leaked-password-protection advisory remains WARN.
- **Windows stable release:** [`myfinhub-v1.5.0`](https://github.com/MariosGiannakaras/MyFinHub/releases/tag/myfinhub-v1.5.0), **published 2026-10-14**, neither draft nor prerelease. Immutable tag directly resolves to the exact production `main` SHA. Provenance publisher #38527378877 SUCCESS; tagged Windows Desktop run [#38527396101](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/38527396101) **both jobs SUCCESS**, covering actual packaged executable/backend, NSIS install/launch/uninstall, integrity and public upload. Public installer [`MyFinHub-Setup-1.5.0-x64.exe`](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.5.0/MyFinHub-Setup-1.5.0-x64.exe) (156,577,901 bytes), SHA-256 `0c8f120b29b132f33e675de9f832c672d2cec3d62d71c4cd31f39bb201d40b68`. Companion [`.sha256`](https://github.com/MariosGiannakaras/MyFinHub/releases/download/myfinhub-v1.5.0/MyFinHub-Setup-1.5.0-x64.exe.sha256) is 96 bytes, SHA-256 `1f0aaa36cadc5547086d39ad9b4db978be6123fbcce000496e5b6c9ed551375e`, independently confirmed equal to the canonical ASCII checksum line containing that installer hash, filename and CRLF. The published installer is an **unsigned personal-use build**; Windows may display Unknown publisher / SmartScreen. Independent CI validation artifact #11876985208 used a separate Windows build and has a different hash; these are not falsely claimed byte-identical, but both are source-pinned to the same release commit.
- **Public metadata closeout:** [PR #565](https://github.com/MariosGiannakaras/MyFinHub/pull/565) publishes canonical stable README/CHANGELOG links and this verified STATUS record. The Vercel deployment of the subsequent docs-only `main` commit must independently pass event-driven Production Smoke; stable release tag/artifacts above remain immutable.
- **Rollback:** preserve v1.4.0 installer and Vercel deployment `dpl_9g9LdWmzVecqhX25uyjJN5ANrTii` as separately verified artifacts; four v1.5.0 migrations are forward-only and must not be reverse-dropped as part of runtime rollback. Main's later documentation-only commits must independently pass event-driven Production Smoke.
- **Scope:** MyFinHub Web/API, database, Windows; Android remains a separate repository and release.

## Historical v1.4.0 production baseline (2026-10-06)

MyFinHub v1.4.0 was the Web + Windows stable release baseline at its 2026-10-06 publication. Its immutable tagged installer and checksum remain available as a rollback source.

- Tagged v1.4.0 release commit: `ef305d040772b68f77d70595afbe12d6ff38cd80`.
- Release-candidate Vercel deployment: `dpl_8TWQfb6uR11xKbJ56Z7eRr3XYDX9`, READY, sourced from that exact tagged release commit.
- Event-driven Production Smoke #172 / run `37536811558`: SUCCESS; exact deployed-SHA equality, public health/security/no-store/401/404 and Frankfurt routing contracts passed.
- Windows release tag: `myfinhub-v1.4.0`, resolving directly to that tagged release commit.
- Windows Desktop tag workflow #3019 / run `37539058589`: SUCCESS.
- Published release: `MyFinHub Desktop myfinhub-v1.4.0` (not draft/prerelease).
- Published installer: `MyFinHub-Setup-1.4.0-x64.exe` (155,945,414 bytes).
- Published installer SHA-256: `c670ca3c47c7c2ae72c7be5acdafad7cf86a1a4156a3262b9f6c76b1b44e41a4`.
- Published checksum asset: `MyFinHub-Setup-1.4.0-x64.exe.sha256`; its 96-byte asset digest `e19efc8fd520246c5d81832bdb569a378f6b234437a5c8dde27b9bf4dc0a982a` matches the expected CRLF checksum record for the installer digest/name.
- At the v1.4.0 milestone, Supabase was `ACTIVE_HEALTHY` on PostgreSQL 17.6.1.155 with 48 migrations through `20261001220945_reject_cross_account_id_collisions`; no release migration or destructive database action was required *for v1.4.0*. Four additive migrations were subsequently applied for v1.5.0.
- The known v1.3.0 Vercel/Windows state remains the documented rollback baseline; no database history rewrite is part of rollback.
- Post-release metadata-only PR #513 advanced `main` to `78aa5ee2df35649a4124e557a905920afc685887`; its Vercel deployment also reached READY and event-driven Production Smoke #173 succeeded, confirming the docs-only closeout did not regress the runtime.

## Canonical integration state

Current canonical integration baseline is the live `develop` branch. This file intentionally does not embed its own volatile merge SHA; use the live branch head for the exact commit.

- #477 is integrated and its final product tree passed the required source/rendered/security/cross-engine/performance/Windows validation.
- #492 records the canonical post-merge completion closeout.
- #493 is integrated and Production Smoke now fails closed when an event-driven production deployment SHA does not match current `main`.
- #491/#472 is complete: current repository-facing product documentation uses the MyFinHub identity while compatibility-critical historical/protocol identifiers remain untouched.
- #465/#464 is complete: post-v1.3.0 `[Unreleased]` coverage is reconciled; released history is unchanged.
- Final Visual produced 216/216 Light/Dark × desktop/tablet/mobile captures, with direct review of all 36 distinct surface/state groups.
- The code-level UI reuse/orphan/consistency audit is complete.

Detailed completion authority remains `docs/completion/APP_COMPLETION_AUDIT_AND_PLAN.md`; live post-completion hardening counters and blockers are owned by issue #490 rather than duplicated here.

### Completion tracker #476

**Implementations 24/24 completed · Sub-implementations 197/197 completed**

### v1.4.0 release closeout

The owner-authorized v1.4.0 release is fully closed. The exact candidate passed the required CI/rendered, CodeQL, Real Stack E2E, Cross-engine, Performance and Windows gates before promotion. The tagged release commit, its verified release-candidate Vercel deployment, Production Smoke, Supabase migration state, Windows tag, installer and checksum metadata refer to one coherent v1.4.0 release identity. Post-release documentation-only commits on `main` may advance the live branch/deployment SHA without changing the tagged application/Windows artifact identity; those metadata deployments remain subject to Production Smoke.

All release-only cells are complete: exact `develop -> main` validation, production deployed-SHA/smoke/integrity proof, Windows publication identity, rollback metadata and stable public download metadata. Detailed evidence remains in #476, PRs #509/#510 and `docs/completion/V1_4_0_RELEASE_CANDIDATE.md`.

## Latest owner-intent/UI audit reconciliation — #503

The newer direct interactive screenshots and two independent audits under docs/audits exposed UI/UX defects that were not caught by the earlier containment-oriented Final Visual acceptance. Therefore the earlier Final Visual PASS remains historical evidence for its tested criteria, but it is **not** the current product-UX closeout authority.

Issue #503 and docs/audits/RECONCILIATION_AND_REMEDIATION_PLAN.md are now authoritative for the non-production remediation wave.

- Confirmed findings are reconciled as R-01..R-16 rather than maintained as two parallel audit backlogs.
- The Dashboard owner contract is explicitly **Μετρητά → Μισθοδοσίας → Αποταμιευτικός** by semantic account metadata, not the weaker cash → operating → savings approximation.
- Gemini-only observations not independently confirmed by the GPT audit are reproduce-before-fix to prevent speculative CSS changes.
- C-01 through C-04 are closed as NOT REPRODUCED; the confirmed R-01 through R-16 remediation items are implemented and accepted by focused exact-head source/rendered evidence.
- Coherent review head `9068f1005f6cc432fe62773b5436aa6a61193d7f` passed CI, CodeQL, Real Stack E2E, Cross-engine, Performance and all Windows gates. Its rendered artifact was directly inspected across the changed Dashboard, Transactions, Savings, Cards, Credit, Loans, Recurring, Reports and Settings surfaces with no remaining product residual.
- Dedicated Final Visual QA run `37488415648` captured and persisted **216/216** Light/Dark × desktop/tablet/mobile screenshots. All 36 distinct surface/state groups were directly reviewed across the six theme/viewport matrices; no clipping, overlap, hierarchy, contrast, focus, responsive or state-communication defect requiring another product patch remained.
- Final Visual evidence is persisted in `7228930f5efc633e3aad1b454e0ca911a8550265`, a screenshot-only `visual-qa/final/**` bot commit. Application source is unchanged from the green coherent review tree.
- The remediation carries the prevention-first defect-learning contract: each confirmed failure is classified by root cause/blast radius, receives the cheapest practical regression lock, and recurring deterministic failures are promoted into narrow preflight instead of being rediscovered by the expensive final matrix.
- Final review head `cc0c943b86ae7c308129fbc59d9e233c9064c525` passed the required CI/rendered, security, real-stack, cross-engine, performance and Windows gates after the `shell-quote@1.12.0` security resolution and bounded Lighthouse-launcher retry correction.
- PR #504 was squash-merged to `develop` as `226c48c481f7371446cb48021c026aba2a99701b`. Live `develop` matched that exact merge commit at closeout.
- The bounded exact-merged-`develop` verification confirmed the 216-entry Final Visual manifest, patched dependency resolution, Lighthouse retry guard and standing batch-first execution contract are all present. No production promotion was authorized or performed.

#503 progress: **Implementations 5/5 completed · Sub-implementations 30/30 completed**.

## Completed post-completion hardening — #490

Issue #490 completed its bounded 4-implementation / 16-sub-implementation hardening workstream. Detailed evidence remains in the issue; this file records only the stable closeout state.

Completed work includes:

- stale stacked integration cleanup and reconciliation of #478/#481/#479/#482/#486;
- reuse of exact canonical rendered/accessibility/error-state evidence for the bounded residual UX sweep;
- bounded architecture/debt review with no speculative cleanup;
- release rehearsal, 48/48 repository/live Supabase migration parity, and the documented current NO-GO release handoff in `docs/completion/POST_COMPLETION_RELEASE_REHEARSAL.md`;
- Production Smoke release-identity hardening through #493;
- repository-facing documentation identity alignment through #491/#472;
- Unreleased changelog convergence through #465/#464.

Repository-hygiene closeout is complete:

- all **48** stale `audit/476-*` branches were removed; live branch search returns zero;
- #487 is complete and closed: `develop` is protected by the active `Protect Develop` ruleset and the repository homepage is the canonical `https://mgfinhub.vercel.app`.

No stale implementation PR is an integration authority, and no `audit/476-*` branch remains.

## Repository administration — #487

#487 is the single canonical tracker for repository-admin settings:

- protect `develop` against deletion and force-push/non-fast-forward updates;
- require pull requests, resolved review threads, strict `validate`, and CodeQL at the established security threshold;
- align the repository homepage to `https://mgfinhub.vercel.app`.

These settings are complete. Active `Protect Develop` targets exactly `refs/heads/develop`, blocks deletion/non-fast-forward updates, requires PR + resolved threads + squash-only, strict `validate`, and CodeQL at the established threshold. The repository homepage is `https://mgfinhub.vercel.app`. Older overlapping #485 is closed as superseded.

## Current rules and workflow

[AGENTS.md](AGENTS.md) owns the durable security, finance, product and delivery rules, including standing release authorization and its approval boundaries. The previous #490-specific authorization limitation remains historical provenance; this status file grants no new permission. Follow the active plan and protected gates, not historical workflow summaries.
