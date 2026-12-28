# MyFinHub — whole-codebase Clean Code and pre-build audit
Owner-directed extension, 2026-12-28 · [#655](https://github.com/MariosGiannakaras/MyFinHub/issues/655) · [STATUS](../../STATUS.md) · [AGENTS](../../AGENTS.md)

## Objective and release boundary

Audit every first-party tracked source/configuration/test surface against all 150 principles and 25 smells in the owner-approved research checklist below. Correct evidenced defects, not stylistic preferences; preserve accepted behavior, finance meaning, architecture, accessibility, responsive design, security, and API/native compatibility. No claim that a finite checklist proves absence of all bugs. No Android repository changes, destructive schema/data work, new product features, production credentials or paid tooling. Historical applied migrations, immutable release artifacts and generated/vendor files are not rewritten; inspect their contracts/provenance, generators and integration where relevant.

**Before the next final release build/promotion:** complete the full source review, resolve every confirmed material defect, complete the checklist with evidence, run the mandatory fail-closed pre-build gate on the exact candidate, then run required build-dependent validation and review/integration/release gates. Existing in-flight M1 postmerge CI is not invalidated. Narrow development/validation builds are necessary to verify fixes or benchmark M4 after the applicable source preflight; never confuse them with a final approved release. Do not pause necessary security work to do cosmetic refactoring. Follow AGENTS coherent batching; M2/M3 security/toolchain reconciliation, M4 measurements and M6 audit corrections share ownership deliberately; no overlapping competing PR, no double-counted findings.

## M6 implementation deliverables (M6a/M6b partial)
- [ ] M6a — Implement/extend repository-native deterministic source audit tooling, tracked-file coverage inventory and missing objective checks, with positive/negative fixtures. Reuse existing hygiene, defect registry and security guards; establish scope and measure baseline before changing thresholds.
- [ ] M6b — Implement root-cause remediation for confirmed audit findings across every owned surface, with focused regression locks, bounded sibling sweep, and evidence for justified exceptions; record discovered remediation batches in STATUS/this plan, split only when coherent and update denominators explicitly if needed. If a reviewed group requires no code, record that fact rather than manufacturing a refactor or counting a review as a code change. Coordinate M4/M5 without duplicating implementation.
- [ ] M6c — Integrate mandatory fast source-quality pre-build gate, exact-head audit evidence/closure enforcement for the final release candidate, and fail-closed regression fixtures; ensure existing CI/build/installer paths cannot silently bypass it; prove valid/invalid paths and retain all required later gates. Document final executable commands and enduring rule in AGENTS at implementation, not a second rules source.

## Audit execution and coverage ledger (validation, not implementation counters)

1. Recover live develop, main, task branches, open PRs, CI and current AGENTS. Integrate M1/M2/M3 via their protected path; check current #747 (supersedes #745) before dependency dispositions. Pin audit baseline and inventory using tracked files, grouped by language/ownership. Each file belongs to a reviewed batch or an explicit narrow exclusion with reason; generated/vendor assets reviewed through source/generator and provenance. Record counts per surface and exact baseline, missing paths, review method and findings. Review all first-party source, not a sample inferred from test counts. Use tools for comprehensive scans and inspect actual findings; review all domain boundaries and each file for applicable semantic criteria. Scope expansion is explicitly owner-authorized for this audit, not a standing whole-repo re-audit on each change.
2. Run current source-only controls on the baseline: defect preflight, security guard, maintenance/registry, hygiene cycles/unused locals/exports/format, TypeScript noEmit (root/app/node/API/tests where included), JS syntax/desktop checks, relevant unit/domain/contract tests, root/API/desktop dependency audits under existing policy. Inspect actual config and script behavior before invoking; distinguish checks requiring npm installation and builds. Existing hygiene is not proof of comprehensive style checking: current format guard checks trailing whitespace, unused-symbol guard targets three TS configs and cycle guard targets src/server/api TypeScript runtime edges. Extend missing coverage only after inventory; preserve intentional dynamic/framework exports, CSS cascade, platform CJS, generated types, historical migrations and compatibility contracts. Prefer pinned existing tooling; add maintained free tools only with compatibility/need review; no arbitrary mass formatter/linter auto-fix.
3. Review each surface: architecture/domain/finance model (src/lib, types, selectors/projections, hooks); React routes/components/shared design system/CSS/auth loading; server/API/authorization/persistence/adapters; Supabase ordered migrations/RPC/RLS/Storage contracts and isolated tests; Electron main/preload/bootstrap/IPC/sandbox/local backups/installer/runtime defaults; scripts/workflows/build/config/lockfiles/HTML/QA harness; tests/fixtures/docs/defect patterns. Include root files and other first-party paths discovered by inventory, not just these examples. For every applicable CC/CS criterion below record inspected scope, exact finding/path/symbol, evidence and disposition. SQL and CSS need appropriate language-aware checks/review; do not pretend TypeScript lint covers them.
4. Triage severity (critical: security/finance/data integrity/authorization; high: broken behavior/architecture/test blind spots; medium/low: meaningful maintainability/performance/readability). Separate confirmed defect, potential smell, intentional justified design, test/tool defect and N/A. No pass from mere absence of scanner output. Fix owning cause and sibling consumers in coherent independently safe batches; preserve interfaces and migration history. Every confirmed material defect gets remediation and regression evidence; non-material suggestions must be explicitly classified and justified, not concealed. Unresolved blocker or missing evidence prevents whole-audit closure. No broad rewrites, blanket suppressions, arbitrary LOC/complexity ceilings, weakened tests/budgets, invented code coverage numbers or premature abstractions. Update active ledger and commits at checkpoints; do not log private data.
5. Pre-build gate design: one deterministic, fail-closed, cross-platform source-quality entrypoint (choose actual script name after existing-script review). Consolidate rather than duplicate guards, separate static checks from expensive post-build checks, no recursion through npm run build/check/prebuild. Run relevant lint/type noEmit, graph/boundary checks, hygiene, source/contract tests, manifest/lock coherence, security and dependency audit checks with existing severity policies; move cheap deterministic failures earlier where possible. Missing required inputs/tools, scanner failure/malformed output or blocking findings fail; no silent skip or broad allowlist. Tests must demonstrate pass and rejection of representative violations, missing evidence and tool failure. Integrate normal root build/prebuild and relevant API/desktop/release workflow entrypoints so packaging from dist requires validated provenance; avoid rerunning expensive checks across redundant jobs when exact same evidence can be reused safely. Verify actual CI dependency graph and paths. Full semantic review remains a human/agent evidence gate, not a fabricated automated score; exact reviewed head and closed findings required before final release build. Do not make ordinary CI repeat a whole-repo semantic audit per edit.
6. Final acceptance: all CC001–CC150 and CS01–CS25 have per-applicable-surface evidence (PASS, FIXED+verified, justified N/A or justified intentional design; OPEN/BLOCKED not accepted). All tracked first-party files covered, exclusions verified, no unresolved material defects, no unreviewed compatibility/security/finance exception. Re-run narrow source guards on final exact candidate; inspect full required CI/CodeQL, root/API/desktop audits, type/build/bundle, rendered desktop/tablet/mobile/light/dark/accessibility/keyboard/loading/error, WebKit/Lighthouse, Windows first-run/clean-launch/installer, triggered Real Stack and isolated database checks. Actual output inspection required for user-visible changes, M4 measured same-case benchmarks and unchanged budgets; no claiming all correctness from green tests. Final release only after protected review/merge, develop push checks and normal release/production verification per AGENTS. #616 independent private source, owner session and hosted recovery evidence stays separate; do not infer or repeat import.

### Required evidence format (maintain ledger within this file or one linked existing structured artifact)
For each criterion and applicable surface: ID | reviewed file paths/symbols or bounded inventory group | tool/command or source-contract review | exact baseline/head | result | finding ID(s) | regression proof/justification. For findings: severity, owning cause, consumers, correction, regression, commit, evidence link and remaining blocker. Keep scope inventory/coverage counts and actual check results; no invented PASS, no unexplained exclusions. Source review results: NOT REVIEWED, OPEN, BLOCKED, PASS, FIXED (verified), N/A (reason), INTENTIONAL (reason + invariant). Start all 175 items NOT REVIEWED; this document specifies work, not an audit result. Track audited surfaces separately from code implementation counts.

## Checklist: all 150 principles
IDs preserve the numbering of the research checklist. Evidence modes: S = source/semantic review; A = objective automated static check where practical; T = behavior/contract tests; R = rendered/runtime/measurement; P = policy/workflow/provenance review. These are review criteria, not universal mechanical rules.

### Foundations (CC001–012)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC001 | KISS | Is the implementation the simplest correct one for real requirements? S |
| CC002 | DRY | Is repeated domain knowledge owned once; distinguish incidental duplication? S/A/T |
| CC003 | YAGNI | Remove confirmed speculative features and abstractions, not required compatibility. S |
| CC004 | WET | Is limited duplication safer than premature coupling? Document judgment. S |
| CC005 | Rule of Three | Examine repeated stable patterns; extract only coherent commonality. S |
| CC006 | Least Astonishment | Names, interfaces and effects match expected behavior. S/T |
| CC007 | Separation of Concerns | UI, domain, I/O and infrastructure roles remain distinct. S/A |
| CC008 | Single Source of Truth | No competing ledger, policy, selector or saved state truth. S/T |
| CC009 | Convention over Configuration | Reuse repo conventions; remove needless knobs. S/P |
| CC010 | Boy Scout Rule | Improve touched defects in scope without unrelated churn. S/P |
| CC011 | Avoid Overengineering | No unnecessary layers, generic frameworks or abstraction tax. S |
| CC012 | Progressive Refinement | Evidence-driven, reversible, incrementally verified improvements. P/T |

### SOLID (CC013–017)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC013 | Single Responsibility | Cohesive module/function/component reason for change. S |
| CC014 | Open/Closed | Stable extension points where real variants exist; avoid speculative plugins. S/T |
| CC015 | Liskov Substitution | Adapters/implementations preserve semantic contracts and failure behavior. S/T |
| CC016 | Interface Segregation | Consumers depend on only needed methods/props/types. S/A |
| CC017 | Dependency Inversion | Domain depends on contracts, not concrete UI/DB where separation pays. S/A/T |

### Architecture and modularity (CC018–034)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC018 | High Cohesion | Related behavior/state belongs together. S |
| CC019 | Low Coupling | Changes do not propagate needlessly across modules. S/A |
| CC020 | Encapsulation | Internal mutable state and details are protected. S/T |
| CC021 | Information Hiding | Public interfaces hide unnecessary implementation detail. S |
| CC022 | Composition over Inheritance | Prefer appropriate composition, no needless class trees. S |
| CC023 | Law of Demeter | Avoid intimate traversal across unrelated objects. S |
| CC024 | Explicit Dependencies | No hidden global dependency or initialization assumption. S/A |
| CC025 | Dependency Injection | External effects replaceable at useful seams without container overkill. S/T |
| CC026 | Dependency Rule | Verify direction from adapters to canonical domain, no reverse infrastructure leakage. S/A |
| CC027 | Acyclic Dependencies | Verify runtime edges including dynamic imports, re-exports, CJS where applicable; distinguish type-only. A |
| CC028 | Stable Dependencies | Volatile details depend on stable contracts; avoid unstable core coupling. S/A |
| CC029 | Deep Modules | Useful implementation behind small coherent APIs. S |
| CC030 | Orthogonality | Independent concerns can change without unrelated side effects. S/T |
| CC031 | Domain Isolation | Canonical financial calculations independent of rendering and storage mechanics. S/T |
| CC032 | Clear Module Boundaries | Explicit owners and enforceable import rules. S/A |
| CC033 | Common Closure | Group code that changes together. S |
| CC034 | Common Reuse | Avoid forcing consumers to import unused capabilities. S/A/R |

### Readability and organization (CC035–048)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC035 | Meaningful Naming | Intent, units and domain roles readable. S |
| CC036 | Consistent Naming | Canonical terms and conventions, preserving public IDs. S/A |
| CC037 | Self-Documenting Code | Structure conveys intent; complex rationale documented. S |
| CC038 | Readability over Cleverness | No obscure tricks without measurable reason. S |
| CC039 | Consistent Formatting | Follow existing style; objective checks and bounded edits. A/S |
| CC040 | Single Level of Abstraction | Keep orchestration and detail at coherent levels. S |
| CC041 | Locality of Reference | Related declarations and use close enough for comprehension. S |
| CC042 | Small Public API | Narrow exports and explicit public consumers. S/A |
| CC043 | No Magic Numbers | Domain constants named with units and meaningful contracts. S/T |
| CC044 | No Magic Strings | Centralize critical discriminants/identities without obscuring text. S/A |
| CC045 | Comments Explain Why | Preserve useful rationale; remove misleading redundant comments. S |
| CC046 | Accurate Documentation | Docs, examples and commands match implementation. S/P |
| CC047 | Remove Dead Code | Confirm actual consumers incl dynamic/framework entrypoints before removal. A/S/T |
| CC048 | Avoid Commented-Out Code | Retain history in Git, not inactive source; preserve real examples. S |

### Functions and control flow (CC049–060)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC049 | Single-purpose Functions | One cohesive task; understandable effects. S |
| CC050 | Appropriate Function Size | Complexity/readability evidence, not arbitrary line limit. S/A |
| CC051 | Minimal Parameters | Meaningful required arguments; coherent parameter objects where useful. S |
| CC052 | Pure Functions | Prefer pure domain calculations; verify determinism. S/T |
| CC053 | Controlled Side Effects | Isolate persistence/network/DOM/IPC effects. S/T |
| CC054 | Command–Query Separation | Reads do not mutate unexpectedly; explicit justified exceptions. S/T |
| CC055 | Guard Clauses | Clear early rejection without duplicated invariants. S/T |
| CC056 | Minimal Nesting | Simplify genuinely confusing branching. S/A |
| CC057 | Explicit Control Flow | Visible async/error/state transitions; no hidden fallthrough. S/T |
| CC058 | Avoid Boolean Flag Arguments | Separate materially distinct behavior or explicit discriminants. S |
| CC059 | Deterministic Behavior | Stable outputs for controlled inputs/time/order. T |
| CC060 | Idempotency | Safe repeat/retry where required, not blind duplicate posting. T |

### Data and types (CC061–072)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC061 | Strong Typing | Express real domain distinctions and public contracts. A/S |
| CC062 | Type Safety | No unjustified any, casts, ignores or unchecked external input. A/S/T |
| CC063 | Immutability | No accidental mutation of shared snapshots/state/history. S/T |
| CC064 | Make Illegal States Unrepresentable | Discriminated valid states and runtime validation at trust boundaries. S/A/T |
| CC065 | Explicit Nullability | Missing/unknown data is handled distinctly, no fake zero/default. A/T |
| CC066 | Exhaustiveness Checking | Cover all union variants and relevant branches. A/T |
| CC067 | Input Validation | Validate external input, SQL/API/IPC/import limits. S/T |
| CC068 | Domain Invariants | Exact cents, balanced splits, transfer neutrality, revision/history and other AGENTS contracts. T |
| CC069 | Canonical Data Model | One authoritative model and versioned compatible adapters. S/T |
| CC070 | Data Integrity | Validated writes, atomic grouping, no silent data loss. S/T |
| CC071 | Derived State | Compute derived values from canonical state, avoid drift. S/T |
| CC072 | Explicit Units | Money/cents, dates/time zones, rates and durations unambiguous. S/T |

### Errors and reliability (CC073–085)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC073 | Fail Fast | Reject invalid states before dangerous work. T |
| CC074 | Fail Closed | Uncertain auth/security denies access without fallback bypass. T |
| CC075 | Defensive Programming | Boundary checks prevent credible malformed states, not redundant noise. S/T |
| CC076 | Design by Contract | Preconditions, postconditions and invariants explicit/tested. S/T |
| CC077 | Graceful Degradation | Recoverable UI/network failure retains valid state and safe access. T/R |
| CC078 | No Silent Failures | Errors visible, meaningful and safe; no swallowed failure. S/T |
| CC079 | Explicit Error Handling | Stable public errors, correct async rejection/cleanup. S/T |
| CC080 | Atomic Operations | Linked financial operations commit together or accurately expose partial state. T |
| CC081 | Concurrency Safety | Revision conflicts, stale session, cross-tab races and FIFO correctness. T |
| CC082 | Bounded Retries | Retry only safe transient operations, bounded; no duplicate writes. S/T |
| CC083 | Resource Management | Abort/dispose timers, listeners, handles, connections and temporary files. S/T |
| CC084 | Observability | Redacted diagnostics/request IDs explain operational failures. S/T |
| CC085 | Recoverability | Tested backup/history recovery contracts, distinguish isolated/hosted proof. T/P |

### Security (CC086–098)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC086 | Secure by Design | Threat review, trusted boundaries, owner/AAL2 and RLS preserved. S/T |
| CC087 | Secure by Default | Fail-closed safe config and protected initialization. S/T |
| CC088 | Least Privilege | Minimum privileges, IPC/API/RPC grants, no service role in runtime. S/T |
| CC089 | Defense in Depth | Independent client/server/DB protections as applicable. S/T |
| CC090 | Separation of Privileges | Secret/vault and ordinary finance boundaries independent. S/T |
| CC091 | Complete Mediation | Every protected path checks actual session/authorization including retries/direct access. T |
| CC092 | Trust Boundary Validation | Validate external inputs, origin, claims and storage references. T |
| CC093 | Minimize Attack Surface | Necessary endpoints/preload/IPC/export only; avoid unsafe execution. S/A |
| CC094 | Secrets Isolation | No credentials, card secrets, tokens in bundles/logs/fixtures. A/T |
| CC095 | Privacy by Design | Masking, storage and download lifecycle consistent with owner policy. S/T/R |
| CC096 | Dependency Security | Lock integrity, audits, advisory ranges, pinned actions and reviewed updates. A/P |
| CC097 | Safe Logging | Redact private data and credential-bearing errors. S/T |
| CC098 | Server-side Authorization | Direct API/RLS negative tests independent of UI. T |

### Testing (CC099–116)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC099 | Testability | Useful seams for deterministic tests without weakening security. S/T |
| CC100 | TDD | For confirmed defects prefer failing regression before fix; not retroactive claims. P/T |
| CC101 | FIRST Fast | Narrow tests fast; distinguish expensive integration/rendered checks. P |
| CC102 | FIRST Independent | Isolated test state, no order dependency. T |
| CC103 | FIRST Repeatable | Synthetic fixtures, controlled randomness/time, reproducible environment. T |
| CC104 | FIRST Self-validating | Explicit assertions and nonzero failure exit. T |
| CC105 | FIRST Timely | Regression coverage written with related changes. P |
| CC106 | Arrange–Act–Assert | Understandable setup, action and expected result. S |
| CC107 | Test Behavior Not Implementation | Prefer contractual behavior; source guards only where they enforce real invariants. S/T |
| CC108 | Regression Testing | Confirmed defect cannot silently recur. T |
| CC109 | Boundary Testing | Exact cents, null, max limits, long labels, periods and state transitions. T |
| CC110 | Negative Testing | Auth denial, invalid input, failure/conflict/recovery. T |
| CC111 | Integration Testing | Actual module/API/DB/desktop interactions using disposable fixtures. T |
| CC112 | E2E Testing | Real critical user journeys, existing required QA. R/T |
| CC113 | Property-Based Testing | Use generated invariant cases where materially useful (money/splits/history/order). T |
| CC114 | Minimal Mocking | Real implementations at key boundaries; justified deterministic mocks. S/T |
| CC115 | Meaningful Coverage | Map critical behaviors and negative branches; no percentage-only claims. S/T |
| CC116 | No Flaky Tests | Triage reproducibility, fix cause; no retries of true assertions. T/P |

### Refactoring and maintainability (CC117–127)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC117 | Continuous Refactoring | Evidence-led small improvements, not perpetual churn. P/S |
| CC118 | Behavior Preservation | Before/after contract tests and visual parity when relevant. T/R |
| CC119 | Incremental Changes | Coherent commits, reversible review and checkpoints. P |
| CC120 | Root Cause Resolution | Fix shared owner; sibling sweep and regression lock. S/T |
| CC121 | Technical Debt Management | Evidence and priority tracked, no hidden material debt. P |
| CC122 | Backward Compatibility | Preserve API, native clients, migration and data contracts. T/P |
| CC123 | Reuse Before Rewrite | Existing primitives/guards first. S |
| CC124 | Evidence-Based Refactoring | Findings, baseline and expected improvement justify change. S/R |
| CC125 | Automated Quality Gates | Fail-closed source and exact-head required gates with tested negatives. A/P |
| CC126 | Reproducible Builds | Pinned runtime/locks/actions, repeatable install/build process; verify actual evidence. P/T |
| CC127 | Code Ownership | Clear module responsibility, branch/task ownership and handoff. P/S |

### Performance (CC128–138)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC128 | Measure Before Optimizing | Baseline and comparable after-measurements (M4). R |
| CC129 | Avoid Premature Optimization | No complexity cost without demonstrated benefit. S/R |
| CC130 | Efficient Algorithms | Review large ledger paths for costly scaling; benchmark. S/R |
| CC131 | Appropriate Data Structures | Correct lookup/order/aggregation tradeoffs. S/T/R |
| CC132 | Lazy Loading | Nonessential work deferred; maintain security, loading and cascade behavior. S/R |
| CC133 | Code Splitting | Total/eager JS/CSS and startup cost measured, not hidden by chunk shifts. R |
| CC134 | Controlled Caching | Correct invalidation, privacy, session and revision boundaries. S/T |
| CC135 | Avoid Redundant Computation | Measure repeated projections/renders; preserve correctness. S/R |
| CC136 | Avoid Redundant I/O | Bound requests/queries without weakening freshness/authorization. S/T/R |
| CC137 | Performance Budgets | Keep existing hard/soft limits and M4 targets. A/R |
| CC138 | Bounded Resource Usage | Limit memory, input size, concurrency and processing. T/R |

### Frontend and React (CC139–150)
| ID | Principle | Acceptance question / evidence |
|---|---|---|
| CC139 | Component Composition | Reuse coherent shared primitives, no needless fragmentation. S |
| CC140 | Declarative UI | UI derived from state instead of ad hoc DOM mutation. S/T |
| CC141 | Unidirectional Data Flow | Clear state/write/receipt flow; no competing sources. S/T |
| CC142 | State Colocation | State near owners; shared domain/session state remains shared. S |
| CC143 | Minimal State | Avoid duplicated derived state and stale synchronization. S/T |
| CC144 | Pure Rendering | No untracked mutation or effects in render; controlled effect lifecycles. A/S/T |
| CC145 | Rules of Hooks | Stable hook order/dependencies, no stale closures; use actual compatible lint/review. A/T |
| CC146 | Shared Design System | Common tokens/primitives and documented variants, no page forks. S/R |
| CC147 | Semantic HTML | Appropriate native semantics/labels and accessible controls. A/R |
| CC148 | Accessibility by Design | Keyboard/focus, contrast, reduced motion, labels and error feedback. R/T |
| CC149 | Responsive Design | Preserve desktop-first, smaller viewport, zoom and theme contracts. R |
| CC150 | Explicit UI States | Loading, empty, error, success, conflict and receipt truthfulness. T/R |

## Checklist: all 25 code smells
Treat as investigation triggers, not automatic violations; use exact scope and cause, no crude line-count or duplication score as sole verdict.

| ID | Smell | Review criterion |
|---|---|---|
| CS01 | God Object / God Component | Multiple unrelated responsibilities/state; coherent extraction if justified. |
| CS02 | Long Method | Inspect branching/intent and abstraction levels; split only for clarity. |
| CS03 | Large Class | Check cohesion and public surface, not size alone. |
| CS04 | Duplicate Code | Detect duplicated knowledge and shared ownership, distinguish intentional cases. |
| CS05 | Spaghetti Code | Trace transitions, asynchronous control and error paths. |
| CS06 | Shotgun Surgery | Inspect change coupling and fragmented ownership. |
| CS07 | Divergent Change | Unrelated reasons for change in same module. |
| CS08 | Feature Envy | Behavior belongs with actual data/domain owner. |
| CS09 | Primitive Obsession | Domain types for money, identities, dates, valid states where useful. |
| CS10 | Data Clumps | Cohesive repeated parameter/data groups. |
| CS11 | Long Parameter List | Identify unclear or unstable signatures. |
| CS12 | Message Chains | Deep navigation into implementation details. |
| CS13 | Middle Man | Remove pointless forwarding only, preserve real compatibility boundaries. |
| CS14 | Speculative Generality | Unused abstractions/options/extensions, prove reachability first. |
| CS15 | Inappropriate Intimacy | Cross-module private assumptions and tight coupling. |
| CS16 | Refused Bequest | Incompatible inherited contract or unsupported methods. |
| CS17 | Dead Code | Check dynamic imports, public framework exports, CSS states, historical contracts before removal. |
| CS18 | Lava Flow | Explain old code and ownership; preserve applied migrations and supported legacy reads. |
| CS19 | Circular Dependencies | Runtime graph and relevant module entrypoints. |
| CS20 | Leaky Abstractions | External callers must know hidden internals, error or storage details. |
| CS21 | Global Mutable State | Uncontrolled shared mutation, cross-session/state leakage. |
| CS22 | Hidden Side Effects | Unexpected mutation, requests, subscriptions or timers. |
| CS23 | Prop Drilling | Pass-through props without purpose; avoid indiscriminate context/global stores. |
| CS24 | CSS Specificity Wars | Review cascade, specificity, duplicated rules, !important; actual rendered proof before change. |
| CS25 | Test Fragility | Tests tied to incidental implementation, timing or literal markup; retain behavioral assertions. |

## Baseline and tracking
- Audit inventory: implemented `npm run audit:inventory -- --ref HEAD` (direct Node CLI emits JSON for exact committed tree, no content), `npm run audit:inventory:test` (four synthetic Git positive/negative fixtures passed locally on Node 22). On preparation branch `chore/655-clean-code-preflight`, temporary narrow no-build workflow produces actual inventory artifact using pinned repo Node version; inspect result, reconcile onto accepted M2/M3 and exclude temporary workflow. Actual inventory workflow [52300285151](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/52300285151) SUCCESS on exact f9fce70a3a84b9164647485d80d2abe239267862; [artifact 18049899593](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/52300285151/artifacts/18049899593) downloaded and verified: 1464 unique tracked entries, domain/state 151, frontend 259, server/API 43, database 75, desktop 16, tests 376, tooling/CI 139, docs 121, assets/evidence 248, root/other 36. Includes 143 frontend CSS files, 74 ordered SQL migrations, root config and HTML; no automatic exclusion. These are counts at that exact tree, not current final release counts. Added `npm run audit:source` and `npm run audit:source:test` using pinned API TypeScript parser to inspect every tracked JS/TS blob (AST edges, per-function decision/nesting estimates, explicit any/non-null/empty-catch and computed-import signals, diagnostics and legacy regex comparison). Reports account for every non-JS/TS extension for later review. Three AST fixtures plus four inventory fixtures PASS locally (Node22/TS5.8.3 synthetic compiler installation); pinned API 5.9.3 run SUCCESS in 52301422533; downloaded [artifact 18052391875](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/52301422533/artifacts/18052391875), verified exact commit/tree, per-file blob identity and total coverage: 1466 tracked, 780 JS/TS files parsed, 686 other entries, 0 parser diagnostics, 13603 functions, 222 explicit-any, 511 non-null assertions, 126 empty catches, 68 nonliteral dynamic imports. Those are review signals, not automatic violations. Confirmed synthetic legacy graph parser omissions/false positives; inspect actual disagreements before changing existing guards. No new runtime dependency or build; no arbitrary complexity limits. Do not infer semantic review from inventory. Principle verdicts: 0/150 reviewed; smell verdicts: 0/25 reviewed; confirmed tooling and updater findings tracked below; no global semantic criterion verdict yet. M6 implementation 0/3 (M6a partial). Prior completed tests do not certify these items. Expand a real inventory/ledger as work proceeds.
- Existing evidence reuse: scripts/dependency-cycles.mjs, unused-symbols.mjs, unused-exports.mjs, format-hygiene.mjs; scripts/security-guard.mjs, dependency-health.mjs, defect-preflight.mjs, quality/defect-patterns.json, docs/DEFECT_INTELLIGENCE.md, root/API/desktop package and workflows. Inspect current source before making coverage claims. Existing CI 52290307824 passed M1, not M6.
- Consult docs/ACTUAL_VS_CONCEPT_RECONCILIATION.md, docs/UI_UX_SYSTEM_AUDIT.md, docs/UX_STANDARDS.md and concept provenance before UI/CSS corrections. Respect all AGENTS domain and approval boundaries.
- Research anchors (reference material, not competing execution rules): [Google Engineering Practices](https://google.github.io/eng-practices/), [Fowler Refactoring](https://martinfowler.com/books/refactoring.html), [Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html), [Ousterhout A Philosophy of Software Design](https://web.stanford.edu/~ouster/cgi-bin/book.php), [Software Engineering at Google](https://abseil.io/resources/swe-book), [OWASP Developer Guide](https://devguide.owasp.org/), [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html), [React Rules](https://react.dev/reference/rules). Checklist is a synthesis, not a claim that every term is a formally standardized principle.

## First confirmed findings and remediation checkpoints

- **CC094/CC097/CC074 — privacy guard tooling defect (OPEN acceptance; fix prepared).** Exact old guard blob `13eb687c8b63a365626b632f7e14e9001b475287` reproduced false PASS on a synthetic token in a tracked file >2 MiB and on an indexed missing file. No real secret exposure claimed. Own cause: silent `continue` on size/read failures, worktree-only scanning. Updated existing `scripts/security-guard.mjs` to fail closed on missing/unreadable/oversized/special entries, bounded 64 MiB reads, check staged bytes when worktree differs, nested .env and existing data rules, same regex patterns, diagnostics without actual secret values. `scripts/security-guard-selftest.mjs` five synthetic tests passed locally Node22; pinned Node24 guard PASS in 52302547709, repeated 52306277130. Integrate with existing CI/prebuild gate and add durable regression lock after protected acceptance. Review sibling `privacy-artifact-guard.mjs` separately; no actual product credential leak asserted.
- **CC027/CS19 — runtime graph parser tooling defect (OPEN).** Actual AST comparison on `5608b53eeb0f7dad81d8cc0125162d4ec74a1dde` found false runtime edges for `import('./lib/eventDeletionImpact').EventDeletionReview` type expressions in `src/App.tsx` and `src/qa.tsx`. Synthetic fixtures reproduce missing namespace re-exports, dynamic import options and false positives from string text. Existing guard does not see all language/runtime surfaces. Reconcile owning parser and consumers with actual AST evidence, preserve lazy finance projection tests; do not change app behavior solely to appease regex. No confirmed runtime cycle from these discrepancies.
- Prioritize product semantic review of highest decision estimates (ContextModal, ReceiptInbox, sharedPurchaseGroupsError, QuickAdd, validateCardStateExtensions), explicit-any and empty catches by trust boundary; inspect contracts and regression tests before refactoring. No threshold or product change from AST counts alone. Prebuild boundary discovery: root prebuild only syncs OCR assets, CI hygiene/check before bundling but root/API audits late, performance fixture invokes Vite directly, Windows from-dist validates only presence before packaging; Vercel installs root only. Design source gate and exact-source provenance without breaking Vercel/API/Windows, no blind duplication or hidden skips.

### AST runtime graph correction — 2026-12-28
- Confirmed CC027/CS19 and CC125 tooling defect: previous regex counted type-level imports as runtime (actual App.tsx and qa.tsx) and missed namespace re-exports/dynamic options or matched strings. Shared `scripts/runtime-module-specifiers.mjs` now uses pinned API TypeScript parser and explicit runtime edge AST extraction, reused by advisory scan, cycle and eager-boundary tests. Existing TS graph remains scoped to relative TS/TSX modules; computed imports and CommonJS are still separate review signals, not certified resolved edges. Historical comparison artifact remains provenance. Parse failure blocks graph check. Existing core CI already installs API dependencies before hygiene/test; Vercel/root-only build does not invoke this graph yet, so future prebuild integration must explicitly solve install prerequisites. No application bundle dependency added.
- 13/13 synthetic Node22/TS5.8.3 tests locally passed. New tests cover type queries, namespace export, dynamic options, import-equals, type named aliases, empty import/export, JSX, lexical lookalikes and malformed syntax. Pinned graph PASS in 52305246954 and 52306277130 (293 TS modules); full eager-boundary test suite pending. No semantic criterion declared globally complete.

### Windows update integrity and resource bounds — 2026-12-28
- Confirmed CC067/072/073/078/080/083/086/087/089/092/109/110/120/138 and CS22 findings in desktop/main.cjs: metadata was buffered before checking limit (latest-release JSON also unbounded), writes ignored short write counts, failed .part cleanup preceded closing handle, downloaded file only checked for existence before executable launch. No evidence that a malicious installer or real credential exposure occurred.
- Prepared owning-path correction: bounded streamed UTF-8 metadata, existing trusted final-host policy, 30s metadata/30min binary request deadlines, strict safe integer published asset size within existing limits, complete writes and bounded exact on-disk SHA-256 verification before ready, cleanup after closing handle, release-bound checksum receipt, recheck before spawning and again immediately before delayed PowerShell Start-Process; helper fails closed and restarts existing app if final verification fails. Preserve explicit confirmation, version-bound IPC, stable release policy, same owner/repositories/hosts, installer limits, no automatic installation or new privileges. Same-user filesystem races cannot be completely excluded; do not claim cryptographic publisher signing or protection from a privileged local process. Metadata size/deadline limits are bounded engineering decisions to verify on actual release workflow.
- scripts/desktop-update-selftest.mjs executes actual main-source functions with synthetic streams and isolated temp files, covering bounded/cancelled metadata, real partial-write completion, short/oversized/hash mismatch/zero-write cleanup, stale/changed installer denial and helper hash ordering. Five new updater tests PASS in exact source-only CI 52306277130; real Windows lifecycle/release checks remain mandatory. No global criterion verdicts yet.

### Protected integration checkpoint — M6 security/tooling batch
- M1–M3 integrated; develop dc16e96cacb70ceda91111f9abe75afe7eaa2096 postmerge CI 52302656454 SUCCESS (8/8). Preparation head 48ec2af8af24ef7ece6f2ad0d4efff0b6abe3a18 passed narrow Node24/API TS5.9.3 CI 52306277130: 18/18 tests, 293 TS runtime graph modules, 1468 privacy entries; source-scan artifact 18053153649 downloaded and independently verified exact commit/tree, all 1468 distinct entries and all 782 JS/TS source blob identities, 686 other entries, zero parser diagnostics, 13658 functions. Non-JS extension groups include 143 CSS, 84 SQL, 25 JSON, 23 YAML, 5 HTML, 1 webmanifest, 1 TOML, 3 shell, 1 PowerShell, 1 batch, assets/docs and other configuration. Review all applicable groups; metrics are not a semantic certification.
- Reconcile exact tested source delta onto verified develop, omit temporary workflow, run regression suites inside standard Vitest via `tests/clean-code-guards.test.ts`, promote proven privacy/updater findings into existing defect registry and update FP-045 parser prevention. The pinned API compiler must be installed before graph tests (normal core CI already does so); no new runtime dependency or release. New integration head needs full required CI and real Windows validation. Continue M6a/M6b/M6c and M4; implementation counts remain 3/6 and 7/13, 0/150 global principle verdicts and 0/25 global smell verdicts. Do not equate complete file inventory with complete review.

### #750 review blocker correction
- Initial Ready a356faf6f33c1162cc8da84bdebde156b9fdb94a: CI 52307245130 and Real Stack 52307244997 failed only at TS2353 `tests/finance-projection-chunk-source.test.ts(17,93)` in validate, Windows lifecycle/clean launch and isolated Real Stack. Direct CodeQL passed. The narrow executable fixtures had not compiled the typed consumer; update `scripts/runtime-module-specifiers.d.mts` to declare optional `fileName` matching actual parser API. Local synthetic TypeScript5.8.3 NodeNext strict noEmit consumer PASS, actual root compiler 7.1.2/full protected acceptance pending. No test or threshold weakened. Ensure declarations accompany JS API changes (including the independent lock coherence validator when reconciled). Existing typed consumer is the regression lock.

### Independent next-batch preparation: artifact privacy and configuration scan
- Prior preparation 48ec2af passed 18/18 pinned fixtures and full 1468 tracked inventory; develop postmerge #748 52302656454 SUCCESS. #750 owns integration of that prior delta, ready head a356faf6f33c1162cc8da84bdebde156b9fdb94a. Do not modify its frozen head. This preparation branch carries a separate follow-up delta from 48ec2af, not a competing PR. Reconcile only the new delta after #750 accepted.
- Confirmed sibling artifact guard defect: known text over 8MiB and read failures skipped, no required nonempty index, follows filesystem links. Harden owning existing script: require nonempty regular index and complete traversal, bound text reads to 64MiB, reject invalid UTF-8, unknown/nonregular artifact types and unverifiable inputs, count explicitly classified binary assets separately (not a binary privacy scan), keep existing forbidden literals/credential patterns/Luhn check without leaking PAN suffix. Four synthetic positive/negative fixtures; actual production-mode dist still must pass with OCR/vendor artifacts (classify evidenced legitimate types if needed, never waive secret checks). No new release or credentials.
- Prepared exact tracked CSS/JSON/webmanifest and SQL migration inventory scan using existing lockfile PostCSS parser (8.5.35), strict JSON, UTF-8/SQL nonempty and unique valid timestamp names. Three synthetic tests and actual no-build run pending. CSS repeated identical declarations are advisory, not automatic deletion. SQL naming coverage is not syntax execution or RLS review; actual isolated PostgreSQL/Real Stack and remaining YAML/TOML/HTML/shell/docs/assets semantic review still required. No fabricated 175-criterion verdicts. Temporary narrow workflow installs root dev dependencies for locked CSS parser and emits report; omit it on integration.

### Pre-build lock coherence component
- #749 failure showed stale linked root dependency metadata can escape Windows packaging/build paths until standard tests. Extract existing root/desktop coherence contract into shared fail-closed `scripts/lockfile-coherence.mjs` with root/API/desktop lock v3 identity and dependency/engine maps, Web/Windows version, exact linked root metadata and file link, pinned desktop tool versions. Invoke before OCR sync in root `prebuild` and before direct `desktop/prepare-build.mjs` output mutation. Existing source test delegates same validator; keep security advisory floors, release identity assertions and actual npm CI. This guard uses no network, Git or installed packages and does not replace full pre-build/semantic or exact-dist provenance enforcement. Four synthetic positive/negative tests and actual no-build command pending. Update source assertions for explicit earlier prebuild and PAN redaction, add synthetic Luhn redaction check. Actual artifact dist validation remains mandatory.

### Narrow validation and typed contract prevention
- Exact 948e5702d1cbe293b16ab69958b9a3ec35e077a5 report from 52307823684/18054848493 independently downloaded and checked against commit/tree, all 1471 paths and 1038 distinct inspected blob identities: 785 JS/TS syntax parses, 143 CSS, 25 JSON, one webmanifest, 84 SQL naming/nonempty checks, 74 unique migration timestamps, zero parser/inventory errors. CSS 5735 rules, 17602 declarations, 464 !important occurrences, 105 imports, zero identical same-context declaration signals; no claim of cross-rule cascade/semantic correctness. 433 entries outside these automated checks require appropriate review; full code semantics remain open. Subsequent 20538615322b19bb9c3de5ad120872324aee57d4 run 52308298205 PASS: 30/30 Node fixtures, actual root/API/desktop/linked metadata coherence, 1473 tracked entries, 787 JS/TS blobs, 253 config entries, 74 migrations, no errors. Artifact 18054772922. Actual release build artifact scanning remains to be verified.
- Initial #750 full review found TS2353: parser .d.mts lacked fileName despite JS fixtures passing. Corrected owning declaration on Ready 99892388897a798ab3bd2cdfae43d50cbca798b0; new exact CI/CodeQL/Real Stack pending. Mirror same typed contract here; declare new lock coherence JS API for TS consumer. Narrow preparation workflow now runs actual noEmit/unused check across root and API, five affected source test files, then a scoped validation build to exercise prebuild/actual artifact guard without publication. No release promotion, no production data, no build-dependent gates waived. Continue only after real results, reconcile follow-up delta rather than stacked branch.

### Validated second preflight and review hardening
- Exact 23d0411e6c4ed6e724aae7550939c0c70a709d47 narrow CI 52308950952 SUCCESS: 30/30 Node fixtures, 68/68 tests across five Vitest files, all three noEmit/unused configurations, actual lock coherence, runtime graph 293 modules, 1474 tracked entries, 788 JS/TS and 253 config entries, 74 migration timestamps, zero parser/inventory errors. Actual build privacy scan 168 text files and 25 known binaries, all hard bundle limits PASS; CSS 560.0 KiB warning remains. No release published.
- #750 review exact 99892388897a798ab3bd2cdfae43d50cbca798b0 all eight required CI jobs, direct CodeQL and Real Stack SUCCESS (2955 Vitest tests, 1265 rendered captures, zero root/API/desktop vulnerabilities). CodeQL inline #43 flags replacement of one tab in a constant test filename that contains exactly one tab; no external input or runtime escaping path. Follow-up fixes the test sanitizer with replaceAll and a two-tab synthetic filename. Do not dismiss security alerts indiscriminately; this is a bounded fixture-only issue. Also found source scanner CLI emits diagnostics but originally exits zero on parse failure; make nonzero exit mandatory, retain report, test invalid committed source (not dirty/untracked). No new semantic verdicts. New narrow checks pending.

### Combined security/tooling review after protected merge rejection
- #750 previous head passed all required workflows, but GitHub rejected squash merge with HTTP 405: CodeQL detected one security-relevant alert blocking merge (#43). Inline comment concerns single-tab replace on a fixed synthetic test filename; scope documented in reply, but actual enforced rule still blocks. Do not dismiss alert or bypass. Correct to replaceAll and two-tab fixture. Exact preparation bdf65eb CI 52313513904 PASS (30 Node fixtures, 68 focused Vitest, type hygiene, actual validation build, 168 text artifacts and 25 known binaries, unchanged hard budgets). No parser/inventory errors, 1474 tracked/788 JS/TS/253 config/74 migration versions; CSS soft warning remains.
- Mandatory revalidation allows one coherent related batch instead of two redundant full cycles: transfer verified artifact/config/lock/parse-exit/fixture source delta onto #750, preserve existing typed declaration, regression wrapper and registry. Seven Node suites in normal Vitest; add FP-050 release artifact fail-closed and FP-051 linked lock coherence, extend FP-045 typed parser contract. Core CI checks locks before installs, emits exact tracked inventory/JS/config reports before build, uploads evidence even on validation failure, runs existing root/API audits and API noEmit before root build. All required gates remain mandatory. Actual combined exact-head checks and protected merge pending. Full 175-criterion semantic ledger and final release gate still incomplete; source inventory counts are not criterion verdicts. No production, schema/data or Android changes.

### Accepted #750 and next semantic/provenance checkpoint
- Exact c079a50945ea0ad2015aa3ddddd0e8e38a421479 CI 52314444493 (8/8), CodeQL 52314444423, Real Stack 52314444566 SUCCESS; 2958 tests, 1265 rendered captures, zero root/API/desktop vulnerabilities, review #43 fixed/outdated. Protected merge succeeded; integrated develop 5353bd34dfe27fe26510981af52e7d70e9605355 verified same 30 changed paths/all blob SHAs. Postmerge CI 52323043358 in progress at discovery. Downloaded exact PR merge-check artifact 18057758467, commit bbfea38f63f65e3e2a0de3539159a6945a62f32c, tree 2bc9c18aa2aa6a29638fd922b826f73f6bc1e915 matches accepted candidate; 1474 tracked paths, 789 JS/TS and 253 config entries (1042 unique matching blobs), 74 migration versions, 0 parser/inventory errors, 432 separately accounted remaining entries. Mobile LCP 5061/5071ms, desktop 1067ms, main JS 522.0 KiB, CSS 560.0 KiB soft warning; rebaseline M4, no improvement claimed.
- Card enum correction source-only CI 52315059108 on 3bdd095928f85d10584db4b17c7c9c53dd335d55 passed 179 focused tests across nine Vitest files, 30 Node fixtures, all three noEmit configs, graph/lock/privacy/inventory. Transfer exact two blobs onto new verified develop-based branch; source owner and both canonical entrypoints checked. Register FP-052. CC061/062/064/067/070/076/092/109/110: FIXED verified at bounded card enum boundary, not a global criterion pass. Preserve genuine legacy omissions, both string variants, existing numeric/null rules; no claim of actual corrupted user data.
- M6c confirmed gap: supported desktop pack/dist from-dist trusted existence of index.html without exact build/source relationship. Add separate Git-clean `build:desktop` path invoking existing normal npm build (lock, compile, Vite, privacy, bundle budget), invalidate receipt before rebuild, record commit/tree and every regular dist file SHA-256/size only after successful build and unchanged clean source; verify before supported desktop prepare:bundle. Reject dirty/untracked source, different commit, missing/malformed receipt, changed/added/deleted files or links. No new dependency; receipt in ignored .qa-artifacts, not distributed, no secret/env values. Ordinary web/Vercel npm build stays Git-independent, direct local desktop development preparation is not installer packaging. Not a signed, hermetic attestation or protection against a local user controlling source/toolchain/receipt. No final release closure claim. Fix adjacent Node22 vs Node24 desktop dev mismatch and use actual npm JS CLI rather than Windows .cmd spawn; retain existing local environment and auth. Five synthetic fixtures and actual narrow validation build pending; full Windows lifecycle/release checks mandatory. Register FP-053. Counts unchanged 3/6 and 7/13.
- Config/asset coverage next: 22 YAML, five HTML, three shell scripts, TOML, PowerShell/batch, SVG/assets/docs and remaining small config files. Root lock has PostCSS but no pinned YAML/TOML/HTML parser; desktop lock js-yaml is not a root tool. Do not silently use arbitrary environment package or force desktop install on Linux; review actual config and use language-appropriate existing CI/runtime evidence, add narrowly pinned tools only if needed. No semantic coverage inferred from counts.

### Provenance preflight failure correction and bounded configuration review
- Exact aa6f0a16115554206169f9c6e05dc3a268a2c11e narrow CI 52324553068 FAILED after successful npm build, privacy guard (168 text/25 binary), and hard bundle budgets; post-build clean-source gate rejected checkout, no receipt emitted. Five provenance fixtures, 161 focused Vitest tests, registry (53 patterns/57 guards), type hygiene and tracked privacy (1477 paths) passed. Actual dirty path was not printed. Independently reproduced default TypeScript5.8.3 project-reference build outputs using synthetic noEmit frontend and dist-node backend: root tsconfig.app.tsbuildinfo and dist-node/tsconfig.node.tsbuildinfo. Likely cause is frontend cache, pending actual pinned TS7.1.2 proof. Explicitly ignore only `/tsconfig.app.tsbuildinfo` (existing dist-node ignore retained), never ignore all *.tsbuildinfo or relax tracked/untracked gate. Report only dirty counts. All ordinary builds now invalidate prior desktop receipt before lockfile check or compilation, including Git-independent Vercel builds; this closes stale receipt retention after an unsuccessful ordinary rebuild. Sixth synthetic test uses actual repository .gitignore and verifies expected compiler caches, rejects arbitrary untracked metadata and confirms invalidation. Actual narrow rerun pending; Windows package gate still mandatory.
- Bounded source review at aa6f0a1: five HTML entries (index, desktop/setup, public/404, qa, payment-flow-qa), Vite config and Vercel config: production entry is index.html, QA entrypoints use separate synthetic fixtures, no direct production build input; recovery UI has restrictive CSP, local script and textContent diagnostics, reduced motion and synchronized progress ARIA; actual recovery bridge error redaction paths need further inspection, not a global PASS. 404 static content uses no script or data reads. Supabase config.toml uses local ports 54321/54322/54323, PG17 and TOTP enrollment/verify enabled, no credentials. Three Bash DB smoke scripts reviewed for local/rollback and disposable database structure; first PIN smoke lacks sibling PGSERVICE/PGSERVICEFILE env guard, further review of explicit local connection protection pending (do not execute against hosted data). Ten YAML workflow/template files inspected for trigger/permissions/inputs and existing pins; dependency-health automatic issue closure may conflict with active #655 maintenance scope, review tracker ownership before changing. Remaining YAML/HTML integration and semantic checks still open. No new global criterion verdicts; 3/6 and 7/13 unchanged.

### Fallback Windows installer security and compatibility correction
- Corrected provenance head a8eb24f2958f4809fcd9e212f340aedcda4d783b narrow CI 52327672282 SUCCESS: 6/6 provenance tests, 161 focused Vitest, three noEmit configs, lock coherence, real build/privacy/budgets, recorded and verified 193 output hashes (artifact 18061923937). Develop postmerge 52323043358 8/8 SUCCESS. Actual clean-source checkout after build now passes; exact generated cache ignore validated, no broad source exclusion.
- Confirmed CC067/073/078/083/086/087/089/092/094/109/110/120/138 sibling defect in desktop/install-windows.ps1 (blob ed716dd67c10727c12f782e93162e5bb13d799b7): obsolete Read-Host prompts for public configuration and server-held vault key, writes pending provisioning JSON (bootstrap later deletes it), Node22 bootstrap conflicts with Node24 packaging, skips API install and uses plain build then from-dist. Previous Windows ValidateOnly provided synthetic keys, so did not enforce current no-provisioning contract. No evidence actual owner entered or leaked a key. Existing runtime bootstrap deletes legacy files; do not extend or execute that cleanup or read private data. Remove fallback provisioning entirely, clear inherited server-only/public override environment variables only inside installer process, preserve both explicit installer modes, app-owned runtime defaults and normal no-argument developer launcher. Use Node24.24.0 (exact actual CI installed version), verified archive fallback and adjacent npm; root/API/desktop installs and same shared source checks/audits/verified desktop:dist. Extract existing root check:source to avoid duplicate builds; normal check retains all previous tests/build.
- Bounded sibling release download correction: exact stable tag/assets and same owner repositories, HTTPS host checks on every redirect, finite redirects, strict published sizes, total deadlines, 2MiB JSON and 16KiB checksum limits, streamed installer into unique temporary .part then exact size/hash, repeat actual hash immediately before execution. Preserve checksum-verified official Node archive bootstrap with bounded request timeout; no new dependencies or publisher-signing claim. Offline ValidateOnly uses synthetic release metadata and memory streams (valid, wrong URL/name/size, oversized/short body), no network/installation or provisioning. Core Windows job removes configuration vars in isolated APPDATA and asserts no writes; narrow temporary Windows job runs same proof before protected review. Actual download network integration and full Windows packaging acceptance remain required where applicable. No production/source install performed in this audit turn. Extend FP-049/053 and add FP-054. Implementation counters unchanged 3/6 and 7/13, global semantic audit still incomplete.

- Initial fallback head 9b4d846615c304639069713f68d94f376fc2d07d narrow CI 52329250236: Windows PowerShell offline validation passed with isolated empty APPDATA/no infrastructure values (job 161843733308). Ubuntu job 161843732350 passed registry (54 patterns/57 guards), 6 provenance fixtures and type hygiene; 184/185 focused tests, sole failure exact existing docs phrase casing (capitalized 'The' after edited paragraph). Restore lowercase phrase in sentence, no test weakening, no runtime code change. Actual full narrow rerun and protected package gates pending. Live release downloads/source installation were not executed by offline validation.

### Ready semantic/provenance/fallback candidate and M5 completion
- Corrected exact head 5e139cc30056f09ea4635ddd389f17603ea0d24e narrow CI 52329599144 SUCCESS: both Ubuntu and Windows jobs, 185/185 focused Vitest (10 files), 6/6 provenance tests, all three noEmit configs, lock coherence, registry 54 patterns/57 guards, actual build privacy and hard budgets, 193 recorded/verified output hashes (artifact 18063083494). PowerShell ValidateOnly passed offline with no infrastructure values and isolated APPDATA unchanged. This does not establish a live downloaded release or source installer execution. Temporary preparation workflow removed before Ready PR; full protected review still required.
- M5b implementation complete: #616 operational checklist reconciled, source-backed guards accepted in #748/#750 and verified develop postmerge, final #749 disposition. Exact rebased bot 36f4ca4d15a7da7d231e98100d33a0360f537f5e on develop 5353bd3 changed only root manifest/lock; CI 52323525771 and Real Stack 52323525739 failed linked-root lock coherence in validate, Windows installer, clean launch and isolated Real Stack. Explicitly deferred four optional upgrades with comment 8155747145, closed #749 unmerged, retained accepted dependency versions and no unresolved current high/critical advisories in accepted audits. Do not claim individual version incompatibility. #616 private source/owner-authenticated/hosted recovery remains open and separate; no destructive/data action. Counters now 4/6 implementations and 8/13 sub-implementations; M4/M6 only implementation workstreams pending. Global 175 semantic verdicts remain incomplete.

### #751 protected clean-launch fixture correction
- Exact Ready b34ea16ed8592517a902720bfb6b04b4e13c1f90 CI 52330454532 FAILED only Windows clean installed launch and its dependent Unified gate; six independent required jobs green, direct CodeQL 52330454475 and Real Stack 52330454486 SUCCESS. Validate 2961/2961 tests (375 files), root/API/desktop audits zero, Windows installer/lifecycle recorded and verified 193 output hashes from exact clean merge checkout e87a045e36425ba015ad1e531aa54d5feb49c545 before pack and dist. Clean-launch job 161847883554 deliberately replaces desktop/runtime-defaults.cjs with synthetic config to isolate production; new guard correctly rejects 1 tracked change, 0 untracked files. This is a CI fixture integration gap, not authorization to allow dirty source. Fix the fixture: read-only checkout with persist-credentials false; require exact GITHUB_SHA and clean source before edit; preserve current synthetic value and production URL assertions; verify single expected path; local-only commit with explicit CI identity, parent equals original checkout, exact single-path diff and clean checkout; print parent/fixture/tree. Run ordinary desktop:dist unchanged; no fixture pushed or published, no bypass/skip or production change. New regression source contract in tests/desktop-first-run-source.test.ts, extend FP-053. Exact corrected full protected review pending, counters 4/6 and 8/13 unchanged. M4 rebaseline 5050/5058ms mobile Dashboard/extreme, perf75/75, a11y100, CLS0, TBT60/72ms, desktop Dashboard1083ms; JS522.0 KiB and CSS560.0 KiB. No measured improvement asserted.

- Corrected 30a8e99ceb015e65348828b75fcb39ac16403e38 CI 52334249400: clean installed Windows launch SUCCESS; actual runner base 88025a2fbfce806a28f7ccc7193d9ef056fa0b55, isolated fixture commit 922b5dae71e40e27a148aaeb7da487b390289aca tree 54592cf6da567b86535dc19dd179b3169f497094; 193 output hashes recorded and verified, actual install/startup/uninstall passed. Other independent required jobs green, direct CodeQL 52334249373 and Real Stack 52334249475 green. Validate 161860886825 stopped early at defect registry: new FP-053 workflow-run URL did not satisfy existing issue/PR-only schema. Replace only that evidence URL with canonical #751; independently verify every registry evidence URL with exact existing regex. Keep actual CI evidence here, never weaken validation. Full corrected-head acceptance pending. M4 independent analysis on chore/655-css-cascade-analysis is separate, no competing integration PR or UI edits.

### Independent portable pre-build source-quality gate
Branch `chore/655-portable-source-preflight` from accepted develop 5d2fd109d948d13ca3340220c87e4d1de6f39db1; #752 still owns concurrent audit, local DB and dependency maintenance integration. Current counters 4/6, 8/13. Confirmed root prebuild checked lock coherence and assets but not the existing defect registry/formatting; API check and direct desktop bundle preparation did not share that tier. Full audit compiler intentionally resolves the pinned API TypeScript 5.9.3; ordinary Vercel root npm ci has no API compiler and may lack Git metadata. Do not copy full Git/parser gate into ordinary build or introduce dependencies to make it work. Add one portable preflight with required source input presence/regularity, existing coherent lock validator, existing registry schema and guard existence, existing trailing-whitespace validator (refactored into callable function without changing scope). Invoke from root prebuild after stale receipt invalidation, API precheck, and desktop prepare-build before output mutation. Keep root tsc/Vite/privacy/bundle and full protected CI/parser/type/security/behavior/release closure unchanged. Five synthetic positive/negative fixtures with no Git/node_modules; focused source contract and temporary workflow uses actual git archive into runner temp, root-only npm ci and normal production build with no Git and no API compiler, then API install/check; no production deployment or user data. Pending actual narrow validation and reconciliation onto #752's eventual integrated head. Transfer exact relevant source/test blobs and this subsection only, no stale plan, temporary workflow excluded. No global criterion acceptance; M4/M6 remain partial.

### Portable preflight validation and desktop residual provisioning correction
- Exact 155d1e3fad0d4f776c9fbba2fa9029f2c59b1a2d CI 52358727219 SUCCESS (job 161944834839): nine Node fixtures, 41 Vitest/four files, privacy1480, actual git-archive root-only npm install and production build without Git metadata or API compiler; portable guard verified 54 registry patterns and 931 formatting files, root hard budgets CSS560.0KiB/main JS522.0KiB/startup555.1/169.8. API installed and precheck/type-check passed. No Vercel deployment. Reconciliation and real Windows validation still required; no M6c completion claim yet.
- Root/config/brand review on accepted develop5d2fd10 inventory artifact18069541078 (tree3caa330d9fe715bb4aca67b60bc1c8995601692f): inspected all 36 root-and-other path identities; 22 branding asset paths, intentional aliases match exact public/desktop Git blobs for the documented vector, PNG, favicon, setup and maskable consumers. Reviewed brand README, root HTML/manifest, Node pin, TS references, Vercel origin/security config, gitignore, Windows launcher, example data envelope, package/lock guard contracts and Vite configs. Full graphic pixel/format review and comprehensive semantic verdicts not claimed. Confirmed stale .env.example instructed installer to import server vault key; recovery runbook described obsolete editable configuration/DPAPI persistence. Bounded follow-through revealed actual legacy desktop/main.cjs still migrates/loads runtime-config/runtime-secrets/pending-provision and accepts renderer setup payload after bootstrap's best-effort deletion; preload retry still invokes save with local config and key version. Clean launch alone could mask this residual branch. No actual leaked secret established. Remove host read/write/migration and local key storage paths, keep bootstrap existing best-effort cleanup unchanged (no new deletion), use application-owned public config only, strip vault/admin values unconditionally from child env, return only progress/diagnostics and no-input retry, reuse preflight/start and guard concurrent retry. Preserve sender authorization, loopback and server proxy, startup diagnostics/redaction, existing UI layout. Correct env example/runbook; executable synthetic VM test for config/child env/recovery state and missing config refusal, strengthened source contract. Extend narrow workflow with focused startup/desktop tests and actual isolated Windows clean-launch job. No hosted database/contact beyond existing isolated CI, no actual user credentials/files accessed. Pending exact focused results/protected integration. Counters 4/6, 8/13; global criterion/coverage ledger remains incomplete. #752 frozen separately.
