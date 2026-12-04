# Product

PhantomDOM-lite is a local-first forensic preview tool. It shows accessibility issues and possible dark-pattern signals in a page so developers, designers, QA testers, students, and non-experts can understand them without reading a raw scanner report.

Pitch: "Flip on Spirit Vision to see accessibility issues and possible dark patterns hiding in a web page, and export clear requirements to fix them."

## Scope
- Three built-in fictional samples: Grimmart Checkout (default), Moonlit Signup, Lantern Books.
- User-pasted HTML (max 200 KB), sanitized before preview.
- Spirit Vision toggle: outlines findings in the preview; a numbered finding list in the parent app handles selection and scrollIntoView.
- Finding details: category, severity, evidence, plain-language impact, copy-only suggested fix.
- Export of a deterministic `phantomdom-requirements.md` (EARS-style, one requirement per distinct rule ID).
- Category mapping: keyboard/focus rules to Banshee; other axe findings to Poltergeist; heuristic dark-pattern results to Mimic.

## Non-goals
- No login, backend, paid API, LLM, analytics, or network calls after load.
- No live URL auditing and no crawling.
- No automatic fixes, no dismiss feature, no Undo.
- No claim of full WCAG conformance, legal compliance, or detection of every dark pattern.
- No Kiro Crew or multi-agent features.

## Messaging rules
- Dark-pattern results read "Possible pattern: heuristic, verify manually."
- Never say "fake countdown detected" from DOM text alone.
- "No automated findings detected" must never be phrased as "the page is accessible."
- Automated checks miss issues that need human judgment. Say so in the UI and export.

## Process
- Staged, spec-first work. Stop for user approval after requirements, design, and tasks.
- Target submission: 11:30 PM IST, December 4, 2026. Official rules control eligibility.
