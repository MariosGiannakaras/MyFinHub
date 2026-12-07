# #649 — real-data finance semantics follow-up

Authoritative scope: [2026-12-07 owner follow-up checklist](https://github.com/MariosGiannakaras/MyFinHub/issues/649#issuecomment-7477242039); durable direction #266. Original #649 roadmap counters are unchanged.

**Implementations 0/6 completed · Sub-implementations 1/12 completed.** M2a code and focused regression guards written; M3a/M3b partially implemented; the other checklist entries remain pending. Do not mark the entire shared-allocation item complete yet.

## Current checkpoint
- Branch: `fix/649-real-data-finance-semantics`; base: `42e1e6d0f259250ce0fe16c9d179d5cd031990f4`. Use live branch head for exact status.
- M2a: shared presentation-only title projection for optional/blank notes, selected counterparty or category/subcategory, and movement-kind fallback; desktop, semantic, mobile, detail and search/action labels reuse it. Existing confirmed legacy kind alignment belongs to M2b. Unit and source regression guards written; rendered acceptance pending.
- M3a: shared signed integer-cent allocation in domain, consumed by Dashboard category totals, Reports subcategory totals and budgets. Confirmed legacy parts replace the parent; kept/snoozed classification does not change category; modern expense-only splits retain canonical semantics. Neutral events are excluded and refunds net exactly once. Transaction list and counterparty report projections still require reconciliation, including alias and category-identity policy.
- M3b: focused synthetic cross-view regression added; further alias/retired identity and complete mixed/neutral/period tests outstanding.
- Validation: source review only; checkout/dependency execution unavailable in this session. Focused tests added but not executed; run defects preflight and relevant tests first, then exact-head required CI/rendered/real-stack/Windows gates on coherent review candidate.
- Integration/release: draft branch only, no merge, no deployment, no SQL/data changes, no Android change.
- Next: reconcile transaction display/filter and counterparty report against confirmed semantic allocations, finish M3 regression coverage; then M1 grouped canonical posting design and atomic lifecycle, M2b confirmed semantic presentation, M4 recurring/obligation linkage, M5 import trust boundary, M6 validation/integration. Use synthetic data; protect independent dates/accounts/receivables, revision/history/backups and AAL2/RLS. Preserve unresolved #649 decisions and do not infer ambiguous historical classification.
