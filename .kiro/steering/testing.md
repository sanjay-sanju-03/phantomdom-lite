# Testing

## Commands
- `npm test`: Vitest, non-interactive. Use `vitest --run`, never watch mode.
- `npm run build`: production build with strict TypeScript.
- Browser checks: run axe against the real iframe document and against PhantomDOM's own UI. Use Playwright only if it is installed. Do not claim browser results that were not run.

## Core invariants (property tests, fast-check, fixed seed)
- P1: contrastRatio is symmetric, between 1 and 21, and equals 1 for identical colors.
- P2: meter score is an integer in [0, 100], is 0 with no findings, and never decreases when findings are added.
- P3: EARS export is deterministic and emits exactly one requirement per distinct ruleId.
- P4: dedupe is idempotent.
- P5: sanitize output never contains script elements, on* attributes, or javascript: URLs.
- Log any counterexample under "PBT counterexamples" in `docs/KIRO_USAGE.md`.

## Unit tests
- Sanitization removes scripts, handlers, unsafe URLs, embeds, and external resources.
- Dark-pattern heuristic fires on Grimmart Checkout and not on Lantern Books. Include false-positive boundary cases.
- Keyboard checks catch intended cases without duplicating axe findings.
- Design token contrast pairs all meet WCAG AA.
- Core UI: sample selection, paste dialog, Spirit Vision state exposes findings, and keyboard operation.

## Manual browser checks
- Overlay stays correct after scrolling, resizing, and repeated scans.
- Clicking a finding scrolls to and highlights its element.
- Keyboard-only path through the whole demo.
- Reduced-motion setting disables animation.
- Self-audit of PhantomDOM's UI with axe. Record serious and critical results, and what was not checked.

## Reporting
- Report a command as passing only after it actually passes.
- List every unverified item in README and the completion summary.
