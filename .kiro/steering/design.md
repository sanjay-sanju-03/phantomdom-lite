# Design

## Theme
"Haunted forensic lab": spooky but legible. The reveal should be memorable in the first 10 seconds. Decoration must never reduce readability or accessibility.

## Tokens
- Background `#09090B`; surfaces `#111114` and `#18181C`; border `#2A2A31`.
- Main text `#F4F4F5`; muted text `#A1A1AA`.
- Poltergeist violet `#A78BFA`; Banshee cyan `#22D3EE`; Mimic crimson `#FB7185`.
- Warning amber `#F59E0B`; success green `#34D399`; focus yellow `#FDE047`.
- Every foreground/background pair used for interface text must meet WCAG AA (4.5:1 for normal text). `src/engine/contrast.ts` checks this in a unit test. Adjust tokens if a pair fails.

## Typography
- System sans-serif for UI. Monospace for code snippets and evidence.

## Layout
- Desktop: preview on the left, findings ledger on the right, with a clear divider.
- Mobile: stack preview above findings.
- Header: PhantomDOM mark, sample selector, "Paste HTML" dialog trigger, Spirit Vision switch.
- Footer: offline/privacy note, axe-core and DOMPurify credits with licenses, and "automated checks are not a full audit."

## Interaction
- Spirit Vision switch is prominent and keyboard-operable with a clear on/off label.
- Filters for category and severity. Finding cards show evidence, impact, and a copy-only suggested fix.
- Empty, loading, error, and no-findings states. The no-findings message says it is not proof of accessibility.
- Dialogs: keyboard-operable, Escape closes, focus returns to the trigger.
- Focus: visible 3px indicator in focus yellow.
- Semantic headings and labeled controls.
- Motion: short animations only. Honor `prefers-reduced-motion` by disabling them.
- Do not use color alone to convey category or severity.
