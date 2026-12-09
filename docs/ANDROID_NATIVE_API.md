# Android native API authentication contract

Status: merged into `develop` via PR #197; included in the MyFinHub v1.2.0 release batch tracked by #199
Consumer: `MariosGiannakaras/MyFinHub-Android-App`

## Purpose

The Android application is a native client of the existing MyFinHub finance API. It does not receive a second finance backend and it does not access durable finance state with a service-role credential.

The native client authenticates with Supabase Auth, completes TOTP MFA to obtain an `aal2` access JWT, and supplies that JWT explicitly as:

```http
Authorization: Bearer <supabase-access-jwt>
```

No real token belongs in source, tests, documentation, logs, screenshots or issue/PR content.

## Explicit opt-in

Bearer authentication is disabled by default in `requireSession`. Only routes that explicitly call:

```ts
requireSession(req, res, { allowBearer: true })
```

participate in the native finance contract.

Current native-enabled boundaries:

- `GET /api/data`
- `PUT /api/data`
- `POST /api/backup`
- `POST /api/import`
- `POST /api/card-secrets` — reveal PAN/expiry/CVV for one card
- `PUT /api/card-secrets` — save PAN/expiry/CVV for one card
- `DELETE /api/card-secrets` — delete PAN/expiry for one card

Browser auth/session/MFA/login/logout endpoints are not native bearer endpoints. The Android application performs password/TOTP authentication through Supabase Auth and then consumes the finance API with the resulting user access JWT.

## Session provenance

`requireSession` returns session provenance:

```ts
type SessionSource = 'cookie' | 'bearer'
```

This is security-relevant. Handlers must preserve the distinction instead of converting a bearer request into a cookie session.

### Bearer precedence and failure

On a route that opts into bearer support:

1. if `Authorization` is absent, the existing cookie access/refresh flow runs unchanged;
2. if `Authorization: Bearer ...` is present, that credential is authoritative for the request;
3. a malformed or Supabase-rejected bearer fails with `AUTH_REQUIRED`;
4. the request must not fall back to a valid ambient cookie after bearer rejection;
5. temporary upstream Auth failures remain service failures rather than being misclassified as invalid credentials.

This prevents an invalid native credential from borrowing a browser session that happens to be present in the same HTTP request context.

## Mutation CSRF/origin boundary

Cookie and bearer mutations have different credential transport semantics.

### Cookie source

Cookies are ambient credentials. Existing browser/Windows mutation requests continue through `assertSameOrigin` and remain protected by `Origin`, `Sec-Fetch-Site`, host and forwarded-protocol checks.

### Bearer source

The bearer credential is explicitly supplied in `Authorization`. Native bearer mutations therefore do not require browser Origin metadata after bearer authentication has succeeded.

This is **not** a CORS relaxation. No `Access-Control-Allow-Origin: *` or other permissive cross-origin browser policy is added. Browser JavaScript remains governed by the existing origin boundary.

Handlers use `assertMutationSessionOrigin(req, session)` rather than bypassing origin checks ad hoc.

## Authorization after authentication

Bearer authentication is only the first gate. Existing authorization and integrity requirements remain authoritative:

1. Supabase Auth validates the access token;
2. `isOwner(accessToken)` requires the configured single owner;
3. `accessTokenAal(accessToken)` must be `aal2` for finance/card-secret access;
4. Supabase database operations use the publishable key plus that user JWT, preserving RLS/RPC enforcement;
5. `PUT /api/data` still requires `If-Match` and rejects stale revisions;
6. existing server-side request validation, bounded bodies, backups and audit behavior remain unchanged;
7. card-secret operations retain owner+AAL2 validation, body whitelisting, rate limiting and server-vault rules;
8. PAN/expiry/CVV remain inside the encrypted server card vault and outside FinanceData/backups.

No service-role or Supabase secret key is required or allowed in the Android APK.

## Cookie isolation

Bearer failures do not manipulate browser cookie state. In particular, a non-owner bearer request returns `AUTH_REQUIRED` without clearing unrelated access/refresh cookies.

Cookie sessions retain the existing cleanup behavior after genuine cookie/refresh rejection or cookie-session owner rejection.

## Android client behavior

The Android app should:

- authenticate with Supabase Auth and complete TOTP until the access JWT is `aal2`;
- store session material only through the Android secure-storage boundary defined by the Android repository;
- send the access JWT only over HTTPS in `Authorization`;
- treat `401 AUTH_REQUIRED` as session invalidation/re-authentication;
- treat `403 MFA_REQUIRED` as insufficient assurance and complete/repeat MFA as appropriate;
- preserve the current revision returned by `/api/data` and send it through `If-Match` for mutations;
- handle `409 REVISION_CONFLICT` by reloading/reconciling rather than overwriting;
- send CVV only to the authenticated owner+AAL2 `/api/card-secrets` endpoint; never include it in FinanceData, logs or diagnostics.

## Regression contract

The merged native path is covered by tests for at least:

- valid owner AAL2 bearer read;
- valid owner AAL2 bearer mutation without browser Origin metadata;
- invalid bearer with a valid cookie still fails closed;
- AAL1 bearer denied;
- non-owner bearer denied without cookie clearing;
- cookie mutation still requires same-origin;
- no permissive CORS header introduced;
- stale revision conflict preserved;
- existing cookie refresh/failure resilience preserved;
- card-secret owner/AAL2 and encrypted-vault restrictions preserved.

PR #197 passed CI #801, CodeQL #755, Cross-engine/WebKit #93, Performance #87 and Windows Desktop #453 on exact head `e0d4ee10ec42688008a4d8436c0df8e42f7a94f2`, with zero unresolved review threads before squash merge.

The Android repository may connect production finance data only after this contract has been promoted through the normal MyFinHub release process and the resulting production deployment has been verified.

## Draft future contract — shared PIN rollout (#621, PR #622)

**Unreleased; Android application changes live in the separate `MyFinHub-Android-App` repository and are NOT part of this PR.** The native owner+AAL2 bearer authentication described above remains mandatory. A shared PIN is an additional requirement, never an alternative to password/TOTP, owner UID, RLS, device revocation or revision controls.

Before the shared PIN can be enabled in production, the Android owner must implement and validate:

1. `GET /api/auth/app-lock` after verified owner+AAL2 bearer login to learn `enabled`, `idleMinutes` and retry policy.
2. `POST /api/auth/app-lock` with bearer auth and JSON `{action:"verify",pin:"<four digits>"}`; on success receive a 256-bit random `unlockToken` bound to the current Supabase Auth `session_id`. Invalid PIN/rate limiting must not imply valid access.
3. Retain `unlockToken` in protected in-memory session state; never store it in logs, screenshots, normal finance backups, localStorage or unencrypted preferences. Attach `X-MyFinHub-App-Unlock: <unlockToken>` to every protected finance API request, including card-secret operations.
4. For user interaction, call `POST /api/auth/app-lock` with `{action:"touch",unlockToken}` at bounded intervals; only real activity may extend the configured 1/5/15/30/60-minute session timeout.
5. On idle, app background/resume, explicit lock, device revocation, logout, PIN change, token expiry, or server `423 APP_LOCK_REQUIRED`, clear local token and protect the UI. For explicit lock, `POST /api/auth/app-lock` with `{action:"lock",unlockToken}`; the server revokes all tickets for that Auth session, including any reused bearer copies.
6. On app restart, show PIN before fetching or rendering financial content. Keep secure login/TOTP session renewal unchanged. Apply the same responsive accessibility, feedback and reduced-motion principles appropriate to native Android.
7. If PIN is forgotten, the server-side recovery route requires new email/password and a fresh GoTrue TOTP challenge; the verified authenticator timestamps must be recent, and the temporary recovery Auth sessions use local-only logout. The Android owner must decide native recovery UI separately; no Android code is changed here.

The source PR now enforces PIN tickets on **all** finance bearer requests when shared PIN is configured. There is intentionally **no UA/platform bypass**. Enabling shared PIN in production before native integration could make an existing Android installation unable to access finance; do not promote the migration or activate the feature until the native readiness/rollout checklist has been accepted. Public/nonfinancial Android update discovery remains accessible so older clients can fetch the compatible update. This section is a **handoff contract**, not a claim that native support already exists or that Web/Windows have passed final tests.

## v1.7.0 Web/API release gate — strict Card Vault new writes (2026-10-28)

This is a **cross-client handoff**, not evidence of Android implementation or production deployment. See MyFinHub [#637](https://github.com/MariosGiannakaras/MyFinHub/issues/637) and `docs/tasks/ISSUE_637_V1_7_0_RELEASE_CANDIDATE.md`. No Android repository code is modified from this workstream.

- **Allowed server PUT new writes:** PAN exactly **16 digits** after removing display separators; CVV exactly **3 digits** when provided; valid month 01–12 and **unexpired** `MM/YY` or `MM/YYYY` expiry, normalized to `MM/YY`. Partial writes may omit other fields but may not be entirely empty. Network/Luhn validity is not imposed by the server.
- **Legacy reads:** previously encrypted PAN up to 32 digits, CVV up to four digits and historic expiry are decrypted without truncation or destructive rewrite. That tolerant **read** mode must not become a tolerant **write** path.
- **Current Android incompatibility:** native new/edit validation still accepts 12–19 PAN and three- or four-digit CVV, plus expired expiry. Such writes can fail with `INVALID_CARD_PAN`, `INVALID_CARD_CVV` or `INVALID_CARD_EXPIRY` once the stricter server is promoted. Correct 16/3/future-valid values remain supported. `MM/YYYY` format alone is **not** an incompatibility.
- **Legacy Android migration:** the Android local encrypted-secret to shared-vault PUT can be rejected for old invalid-for-new-write fields; current Android retains its encrypted local values on failure, but must not tell the user that server synchronization succeeded. Check partial card-profile creation separately from vault save failure and preserve retry/recovery paths.
- **Android owner action before MyFinHub production promotion:** align native PAN 4×4 autospace, exactly 16 digits, exactly 3 CVV and non-expired expiry across create/edit, viewmodel/save and migration logic; preserve local legacy encrypted reads, avoid dropping local secrets on failure, show precise partial-success/error states, and add native request/MockWebServer tests for valid input, 12–15/17–19 rejection, four-digit CVV, expired expiry and legacy migration failure. This is a separate Android workstream requiring its own validation.
- **Deployment decision:** do not treat unchanged Android source as compatible, silently widen server writes, or claim an Android QA PASS. Either independently verify an aligned Android release/client strategy or record an explicit owner acceptance of these specific Android write/sync failures before promoting strict MyFinHub API changes. Independently keep owner+AAL2/TOTP, bearer provenance, RLS, app-lock PIN gate and secure vault-key boundaries unchanged. Android shared PIN (#345) is separate from this card-input requirement.


## M4b integrated contract — explicit non-card liability payments (#649, unreleased)

The Web/API/Windows workstream implements a dedicated `loan_payment` canonical event with one negative real-account leg, `loanId`, exact EUR `loanAllocation: { principal, interest, fee }` and explicit `installmentCount` (0 means no installment completed). The three components must equal the gross cash payment. The existing gross installment preset is an estimate, not a limit on evidenced actual cash: payment above it does not change the preset, infer a principal balance or invent completed installments. Expose schedule mismatch; keep principal and count guards. Only interest plus fee affect actual expense; principal never credits the synthetic card account or creates a receivable. `Loan.principalBaseline: { date, principal }` is optional owner-evidenced closing-day principal, distinct from gross installment obligation and undated legacy paid amounts. Missing evidence is unknown. Ordinary saves cannot repurpose an existing explicit event, strip its verified baseline, or economically modify anchored payments without re-verification. A separately confirmed principal re-verification replaces the current anchor only while appending the exact previous date/principal and a nonblank reason to `Loan.principalEvidenceHistory`. Preserve that array in order on all reads/writes; no same-revision economic payment changes, no deletion or rewrite of prior evidence. The latest anchor alone drives the projection; dates before it are unknown, and previous evidence remains visible as superseded, not current fact. Existing historical loan-as-card entries remain readable, not automatically reclassified.

**Compatibility gate, not a native implementation claim:** unknown event kind, new nested fields and zero installment count must be preserved through native read/display, complete-document save, import and unrelated mutation. An older client that decodes unknown kinds to expense/card payment, normalizes zero to one, or rebuilds event/loan JSON may misreport or lose evidence. A valid old bearer session is not evidence of compatibility. Before activation, coordinate independent Android acceptance (including fixture read/write preservation, cash/spending and principal projections, partial count, unsupported edit handling and history), or an explicitly approved safe compatibility strategy. The contract was accepted on [#704](https://github.com/MariosGiannakaras/MyFinHub/pull/704) and integrated into develop; see the [canonical finance checkpoint](audits/ISSUE_649_REAL_DATA_SEMANTICS_STATUS.md). No Android repository changes or production activation. Frozen v1.7.6 #702 is a separate earlier subset and does not include M4b.

Read-only review of active Android #639 at `a7716dc` identified concrete incompatibilities: `CanonicalLoanLendingParity.kt` and `CanonicalLoanPaymentHistory.kt` normalize zero count to one; the typical payment-day projection includes partial payments; `CanonicalLoanPaymentEntry.kt` intentionally blocks non-card liability writes pending the upstream model. Coordinate native acceptance via existing #638/#639, not a second Android implementation in this repository. Do not activate M4b before a verified compatible strategy.

## #713 integrated recurring due-cycle contract (not released)

Accepted Web/API/Windows source is integrated in develop `905fb044ebccc6575be1492945a0fc8f050ea8b5`; exact review CI, Real Stack, CodeQL and postmerge CI passed. [Evidence](https://github.com/MariosGiannakaras/MyFinHub/pull/713#issuecomment-7531017867). Owner directed independent completion of this repository; separate Android implementation is not an integration prerequisite. This document describes the compatibility requirements/impact, not native runtime acceptance, and no Android changes were made. Preserve legacy bearer support, owner/AAL2, RLS, revision and fail-closed unsupported writes. New production activation remains subject to applicable protected recovery and compatibility checks. #702 now prepares the combined accepted release; no deployment or migration applied.

An optional `FinanceEvent.recurringCycle: { dueDate: YYYY-MM-DD, settled: boolean }` targets one owner-selected recurring obligation independently of the actual expense event's `date`/amount. Only an expense linked to an existing recurring definition may carry it. `settled=false` is an explicit partial/non-final payment; actual cash is still booked once. Existing events without metadata retain their established fallback, with no silent historical rewrite. Read/write/roundtrip and unrelated edit preservation of this nested field, receipt recovery, actual-month reporting, cycle-month reporting and valid late/partial payments must be independently verified for native clients before activation. Price history will require a further contract review. Do not strip the field, coerce a partial to settled, or treat a prepayment as a second forecast charge. No native implementation claim, no Android repository changes, no production activation. #702 prepares the combined accepted develop release; no production activation.

## #713 integrated dated recurring expected price (not released)

`RecurringItem.priceHistory` is an optional ordered array of exact-cent expected-price points: `{effectiveDate,amount,amountMode,estimateMin?,estimateMax?}`. A point applies inclusively from its date to the day before the next point, based on the obligation due date, not the cash posting date. Top-level amount/mode/range mirrors the latest point for legacy reads; this is not proof of correct old-client display of future prices. Undated legacy definitions keep their existing estimate fallback; earlier dates before the first documented point are unknown once a dated history is present. Actual booked receipts are immutable in this projection. Same-date corrections use the ordinary revision/history writer. Native clients must preserve every price point and nested payment cycle across reads/writes, correction/history and unrelated mutations; do not activate before verified native compatibility. No Android changes, no production data change.

## #713 integrated grouped personal expense split (not released)

The existing neutral-transfer or genuine-advance root remains unchanged. Its optional single personal child may now be either the existing expense or a canonical expense-only `split` event (at least two uniquely identified positive exact-cent parts, total equal to the personal share, one real source-account leg). Both share the same root ID and revision stamp. No new posting kind, synthetic clearing account, or additional personal expense is created. Existing single-category groups remain valid. The forward-only candidate migration `20261208200000_guard_grouped_personal_allocations.sql` updates the existing security-invoker group guard to enforce the same expense-only, positive exact-cent balanced allocation shape at direct RPC boundaries, and reject partial personal-child edits with an unchanged root timestamp. It changes no event schema, privileges, or historical rows. Native read/write and history must preserve the split child, its categories/parts, group identity, actual legs and linked repayments; verify unrelated writes and older-client partial-edit rejection before release. Local PostgreSQL and exact #713 Real Stack passed; preserve the native compatibility boundary before any incompatible activation. No Android repository or production mutation.

Cycle identity for supported cadences is one service per due month; explicit due date is independent of actual posting date. The legacy linked nonmonthly fallback uses nonoverlapping due-month-to-next-cycle-month windows; conflicting explicit dates do not establish an exact remaining estimate. The editor preserves explicit historical targets when schedule definitions change and permits owner-confirmed correction without silent field removal. Dated-price and cycle metadata persistence/old-client rejection and history are covered by the new isolated Real Stack fixture; that fixture passed in exact #713 Real Stack 48147968967. Native acceptance remains mandatory before activation.

## #713 integrated complete/incomplete financial position

Read-only Web/Windows projection uses canonical account balances, receivables, existing credit ownership/residual and evidenced external loan principal. No FinanceData shape or API change for this projection; numeric ledger-only legacy subtotal is not complete net worth when principal is unknown. A native UI must distinguish unknown principal from zero and avoid netting card debt twice, but no Android implementation is included or authorized by this change. Existing backend compatibility safeguards and production release gates remain applicable.

### Needs/wants analytical metadata (E9 — candidate, not activated)

Optional `state.settings.expenseAnalysis` contains `categoryDefaults` keyed by existing stable expense category/subcategory identity ID and `overrides` with `sourceId` (exact `legacy:<id>` or `event:<id>`), optional `partId`, `direction: 'expense'|'refund'` and `classification: 'needs'|'wants'|'unclassified'`. This is analytical metadata, never a ledger kind or posting leg. Explicit unclassified suppresses a category default; absence inherits a default only for actual expenses. Refunds require explicit owner evidence and do not inherit an expense override after an expense/refund direction change. Preserve stable historical IDs and aliases, including retired identities; deleted postings contribute nothing but metadata remains available to history. Actual monthly income is the ratio denominator only when positive. Savings is the canonical positive contribution flow, not expense or mandatory target; ordinary withdrawals/transfers out of savings do not create negative expense or alter that contribution metric.

The current candidate uses the existing revisioned finance state and validates bounded preference shape, identity and duplicate keys on ordinary API writes/imports. The ordinary mutable API rejects omission of an existing preferences object; deliberate clearing keeps an empty object, and the dedicated history RPC is a separate path. No new SQL schema or posting mechanism. Native clients must demonstrate exact field preservation and authenticated roundtrip, unrelated edits, category rename/move/retire, deliberate clear, Undo/Redo, revision conflicts and receipt recovery before activation; API guard alone is not evidence that every direct database/native path preserves metadata. Android code is out of this PR. No new mandatory target or default classification is introduced.
