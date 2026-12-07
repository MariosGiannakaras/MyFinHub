# MyFinHub — instruction discovery and precedence

**Read before changing this repository.**

1. Read the entire `AGENTS.md`, including its execution/safety rules, durable owner/product decisions and Delivery workflow. It is the canonical version-controlled repository instruction contract; if automatic loading truncates the file, read the remainder directly.
2. Treat [historical issue #266](https://github.com/MariosGiannakaras/MyFinHub/issues/266) only as decision provenance. Its accepted owner/product contract has moved into AGENTS.md; no permanent open rules issue or separate instruction lookup is required.
3. Inspect live open issues/PRs and CI to determine the active workstream. Remember: `main` is release/production, `develop` is routine integration, and an active task branch may contain newer task state.
4. Start from `STATUS.md` for the current workstream index, then read the relevant branch-owned repository plan and any linked active issue/PR. The explicit current checkpoint is authoritative for scope, counters and pending work; live GitHub gates supersede dated snapshots.
5. Read any owner-supplied canonical/reference artifact relevant to the task. Concept images define visual direction, not independent finance/behavior semantics.
6. Continue from current implementation state; do not restart completed work or wholesale-merge stale overlapping branches.

## Precedence

For repository work, apply instructions in this order:

1. explicit current-task owner instruction;
2. `AGENTS.md` for repository execution and technical safety rules;
3. durable owner/product decisions in `AGENTS.md`;
4. task-specific issue/plan/status documentation.

More-specific safety constraints remain binding unless the owner explicitly supersedes them.

## Source-of-truth discipline

Do not duplicate the full standing instruction set in this pointer or an issue. Keep repository execution mechanics and durable owner/product decisions in `AGENTS.md`, and durable detailed project contracts/runbooks/task scope and changing checkpoints in their existing repository documents and `STATUS.md`. Issues/PRs are live coordination, decision or alert records; prefer linking canonical files to duplicating documentation. Preserve material provenance and necessary open work. Production `main`, integration `develop`, task branches and design references are different evidence layers; never collapse them into one source of truth.
