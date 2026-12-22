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

The renderer ignores trace headers: each render request starts its own trace. The API
rejects redirects on this request.
`stam dev` gives the API a direct connection to the development renderer's
loopback listener. Browser PDF requests still use the public renderer domain.

PDF rendering and HTML prerendering share one FIFO queue in `BrowserPool`.
Up to four attempts run concurrently. Each takes an idle browser or launches
one if none is available. A browser becomes available again after page cleanup.
Disconnected browsers and browsers with 50 attempts (including failures) are
replaced before reuse.

Each PDF attempt has a `pdf.render` span with its retry index. A failed
attempt records a fixed failure type; document contents and browser errors are
excluded from the span. Retry logs are warnings. When retries are exhausted,
exception reporting receives the final PDF or prerender error and emits a single
ERROR log under the renderer's logger. Browser launch failures still skip retries.

## Prerender cache

Prerendered pages are cached on disk for 12 hours, in files named after the SHA-256
hash of the URL. The cache is cleared on boot and expired files are removed every hour.
Failures are reported as `backend.renderer.cache_read`, `cache_write`, `cache_purge`
and `cache_clear`, separately from render failures.

## Renderer metrics

With `STAM_METRICS_PORT` configured, metrics are independent of trace sampling.

| Metric                                        | Meaning                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stamhoofd.renderer.queue.wait`               | Milliseconds from scheduling to the start of a browser queue callback, before any browser launch. One sample per dequeued attempt, labeled `operation=pdf` or `prerender`. Cache hits do not enqueue an attempt.                                                                                                                                   |
| `stamhoofd.renderer.pages.active`             | Renderer-owned pages currently rendering or being closed, labeled by `operation`. A failed close ends the renderer's ownership and increments the failure counter.                                                                                                                                                                                 |
| `stamhoofd.renderer.browser.failures`         | Lifecycle failures by `stage`: `launch`, unexpected `disconnect`, `browser_close`, `page_open`, or `page_close`. A single Chromium failure can affect several stages.                                                                                                                                                                              |
| `stamhoofd.renderer.retries`                  | Repeat calls made within the existing retry budget and time window, labeled by `operation`. Launch errors propagate immediately; a prerender retry can find a cache hit.                                                                                                                                                                           |
| `stamhoofd.renderer.prerender.cache.outcomes` | One `outcome` per lookup (`hit`, `miss` for missing or expired entries, `invalid` for malformed JSON or missing fields, `read_error` for other filesystem failures), and one per write (`stored` or `write_error`). A miss or invalid entry proceeds to rendering; a read or write error is reported, but the page is still rendered and returned. |

Use queue wait to identify time spent waiting for a browser slot. It excludes
the dequeued attempt's own browser launch, rendering and cleanup. Use
`pdf.render` spans to inspect the work after a browser is acquired.

Metrics contain no URLs, file paths, document identifiers or browser error
messages. Host monitoring owns Chromium CPU and memory usage.

## Synthetic render verification

The renderer test suite sends a signed multipart PDF request over HTTP, renders
fixed HTML in Chromium, and checks the PDF response and cache write.

For a deployed check, use a dedicated synthetic document and an account that can
read it. Fetch `/v<version>/documents/<id>/html` from the API for a fresh grant.
Immediately POST the exact HTML as the `html` file to
`/v<version>/html-to-pdf` on the renderer. Use `x-cache-id`, `x-cache-timestamp`,
`x-cache-expires`, and `x-cache-signature` from the API response as multipart
fields `cacheId`, `timestamp`, `expires`, and `signature`, respectively. Post
directly even if the document has a cached PDF so every check uses Chromium.

Require HTTP 200, `application/pdf`, a `%PDF-` header and an `%%EOF` marker
within a bounded deadline. Use a fresh grant on each run, do not follow redirects,
and keep the synthetic document, grants and PDF bytes out of monitor output.
Alert on failed or missing checks independently of the application scrape. The
probe requires only access to the fixture document; the internal signing key
stays with the API and renderer. `/health` does not exercise PDF generation.
