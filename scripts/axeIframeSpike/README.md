# axe-in-sandboxed-iframe spike (throwaway)

Checks whether axe-core, run from the parent page, can audit the `contentDocument` of an iframe with `sandbox="allow-same-origin"` (no `allow-scripts`) and a CSP meta (`default-src 'none'; style-src 'unsafe-inline'; img-src data:;`) inside `srcdoc`.

## Steps

1. From the project root (`c:\Users\DELL\Desktop\PhantomDOM`), run:
   ```
   npm run spike:axe
   ```
   (equivalent: `npx vite scripts/axeIframeSpike --port 5199 --strictPort`)
2. Open `http://localhost:5199/` in a normal desktop browser (Chrome, Edge, or Firefox). Note which browser and version.
3. Wait for the status line to change from `Status: running axe...`.
4. Copy back to the user/agent:
   - the visible status line (starts with `Status:`), and
   - the full contents of the `<pre>` under **Result JSON (copy this block)**.
5. Optionally repeat in a second browser and label each result.
6. Stop the server with Ctrl+C.

## Expected on success

The status line reads `done, N violation(s)` with N greater than 0. The sample has an image without alt (`image-alt`), an unlabeled input (`label`), and low-contrast text (`color-contrast`). jsdom does not do this; only a real browser is meaningful. If axe throws or `contentDocument` is null, the page shows the real error name, message, and stack. Report it as is; do not retry with changed settings.

The JSON records user agent, axe version, the sandbox attribute actually set, whether `contentDocument` was non-null, and the violations.
