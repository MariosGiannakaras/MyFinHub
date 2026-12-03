# Compact Settings appearance fit — #649 follow-up

Baseline `develop@94b8978a7b98080e82e803315ac1d8734a0c6027`; [#692 acceptance](https://github.com/MariosGiannakaras/MyFinHub/pull/692#issuecomment-7387094884), [finding](https://github.com/MariosGiannakaras/MyFinHub/issues/649#issuecomment-7387104425). Distinct from accepted #691 (7/7 · 15/15) and original roadmap. No release, Android/#688, finance, auth, schema, dependencies, other settings or new features.

## Implementation checklist

**Implementations 1/1 completed · Sub-implementations 2/2 completed** (source/guard status; validation and integration pending).
- [x] Compact Settings appearance composition.
  - [x] Reflow based on actual appearance panel content width, retain shared radio geometry/labels, semantic theme, roving keyboard selection and all three size/theme values.
  - [x] Add source contract and actual rendered content bounds/target/selection checks to the existing theme and desktop-host QA, including exact 1100x760, nearby split/single-column widths, wide, tablet/mobile and large text.

## Evidence and risk

#692 Ready passed all mandatory gates and Real Stack. Post-merge [CI 47166651399](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47166651399) FAILED on mobile-dashboard Lighthouse median performance 64 < 65 and LCP 5677ms > 5500ms; loading-shift and other six mandatory jobs passed, Unified correctly failed. Compare [passing artifact 15737870937](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47131319009/artifacts/15737870937) and [failing artifact 15756831483](https://github.com/MariosGiannakaras/MyFinHub/actions/runs/47166651399/artifacts/15756831483): same QA JS/CSS content-addressed asset names and text H1 LCP, same Chrome, comparable CPU benchmark index, prior median LCP 5123ms/perf 66, current 5099/5677/5828ms individual LCPs, longer provider-logo request timing in failing samples. This establishes tight synthetic performance headroom and variable timing, not a confirmed source regression or proof of infrastructure failure. No same-head retry of product assertion, no thresholds changed, no speculative finance/brand changes. The new bounded Settings candidate must pass the entire mandatory matrix including unchanged performance limits; if still failing, investigate LCP dependency/trace and genuine product bottleneck before acceptance rather than retrying to green. The post-merge integration result remains failed on the old SHA.

Compact 1100x760 screenshot is pixel-identical before/after #692, visible overlapping Greek text in 54px appearance buttons; 1440 widths ~102px fit. Both radio groups share ReadabilitySettings / text-size-picker. Preserve wide layout; stack copy over full-width choices when panel content <=480px; use two columns when panel <=310px rather than viewport-only decision. Shared label wrapping is a fallback; no reduced font or hit target. Synthetic isolated Chromium probe with actual relevant CSS, representative panel sizes 380/550/500/320/310/350/290/700 and three text preferences: old 6/24 failing combinations, new 0/24; at 380px old ~54px buttons, new ~109px, wide 550px unchanged ~102px. This is diagnostic only; no full app checkout. Exact source preflight and real browser guard in existing suites, no screenshot baseline relaxation. 

## Acceptance and next action

Freeze this bounded Ready head on current develop; all mandatory CI/CodeQL and actual rendered Settings 1100x760, adjacent widths, large text, tablet/mobile Light/Dark evidence must pass and be directly inspected. Preserve selection/keyboard/accessibility, 44px minimum existing target and unchanged hard CSS/JS/performance budgets. Merge only after accepted; verify post-merge CI. #692 public installer checksum and metadata reconciliation are already integrated but its terminal integration gate was not green; candidate must restore green develop. No production authorization. #688 and three genuine original roadmap owner decisions independent.
