# Stamhoofd Renderer service

PDF cache reads require an API-issued signature over `pdf-cache`, the cache ID,
the exact version timestamp, and an expiry timestamp. HTML rendering signs
`html-to-pdf`, the cache ID, version timestamp, expiry, and HTML. Both grants last
at most 60 seconds; cached HTTP responses must not reuse them. The document client
always obtains a new grant through the API's current document permission check.
A grant already issued before permission revocation remains usable until expiry.
Deploy API, renderer, and document clients together: old unsigned cache requests
and non-expiring render signatures are rejected. Invoice generation uses the same
expiring render transport.

Invoice PDF requests can carry a sampled W3C `traceparent`. The API sends a
separate `x-stam-render-trace` signature binding that exact header to the render
grant, over HTTPS or literal loopback HTTP, and rejects redirects. The renderer
checks the grant and expiry before checking this proof. A missing or invalid
trace proof leaves the request in its own trace and does not affect render
authorization. The renderer does not accept `tracestate` or baggage on this edge.
`stam dev` gives the API a direct connection to the development renderer's
loopback listener. Browser PDF requests still use the public renderer domain.

PDF rendering and HTML prerendering share one FIFO queue in `BrowserPool`.
Up to four attempts run concurrently. Each takes an idle browser or launches
one if none is available. A browser becomes available again after page cleanup.
Disconnected browsers and browsers with 50 attempts (including failures) are
replaced before reuse.

Each PDF attempt has a `pdf.render` span with its retry index. A failed
attempt records a fixed failure type; document contents and browser errors are
excluded from the span.
