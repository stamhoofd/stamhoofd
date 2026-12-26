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
one if none is available. Each render opens a page in its own browser context.
A browser becomes available again after that context is closed.
Disconnected browsers and browsers with 50 attempts (including failures) are
replaced before reuse.

## Network and browser-state isolation

Document HTML is written by organization administrators, prerender URLs come
from callers, and a prerendered webshop page runs the custom code its
organization configured. Chromium is therefore treated as running untrusted
content. The layers below are independent: each lists what it does and what it
does not cover.

**1. Per-render proxy (`RenderProxy`), the primary layer.** Every render gets
its own browser context, and that context can reach the network only through
its own forward proxy inside the renderer process (loopback, its own random
port, stopped when the render ends).

- The proxy only serves a host and port after the request filter (layer 2)
  approved a request to it for this render. Connections the filter never sees
  (popups, form targets, shared and service workers, WebSockets, and requests
  Chromium makes on its own inside the render's context) are refused unless
  the filter already approved that host and port for this render. A popup to
  the page's own host is therefore still served by the proxy; layer 3 stops
  the render when a popup opens.
- For each connection the proxy resolves the host itself, refuses when the name
  is internal (`localhost`, `*.local`, `*.internal`, single-label names) or when
  any resolved address (A and AAAA) is not a public address (loopback, private,
  link-local and cloud metadata, carrier-grade NAT, unique-local, multicast,
  reserved, IPv4-mapped forms of those), and then connects to an address it
  checked. Chromium never resolves the name, so a DNS answer that changes later
  (rebinding) cannot move a connection.
- Tunnels (`CONNECT`, used for https and WebSockets) are only opened to ports
  443 and 80; in development to any port. Plain http is forwarded to any port
  of a public host.
- There is no origin allowlist for assets: any public host works.
- Names are looked up with a DNS resolver per render that does not use Node's
  thread pool: lookups run in parallel, give up after 5 seconds, are cached per
  render and are cancelled when the render ends. When only one address family
  answers, its addresses are used after one more second; connections only go
  to addresses that were checked. At most 50 distinct hostnames per render are
  looked up. Names that only exist in the hosts file are not found, except in
  development.
- A broken or hostile origin cannot take the renderer down: a malformed or cut
  off response fails only that resource. An origin that accepts a connection
  and then stays silent is given up after 10 seconds (plain http, and https
  before the first byte comes back), well before a render's 30 second timeout.
  An https origin that goes silent after its first bytes is not noticed by the
  proxy; that request waits for the render timeout.
- Not covered: traffic that does not use an HTTP proxy. Chromium is started
  with QUIC disabled and WebRTC limited to proxied UDP for that reason. It does
  not inspect https content, and it cannot tell which frame or resource type a
  connection is for. The proxy has no credential: another process on the same
  machine could connect to its port, but only to hosts the running render
  approved and the destination policy allows.

**2. Request filter in the page (`RenderGuard`).** Requests that Chromium
reports for the page (navigations, redirects, frames, subresources) are paused
and checked against the same policy, plus rules the proxy cannot apply:

- PDF: every navigation is refused, and every resource type except images,
  fonts and stylesheets.
- Prerender: images, fonts, media, stylesheets, WebSockets and event streams
  are skipped.
- A login prompt (401 or 407) is answered with empty credentials and then
  cancelled, so it fails only that request instead of waiting for a timeout.
  This answers every scheme, not only Basic: an origin that asks for NTLM or
  Digest receives a handshake with an empty user name (an NTLM handshake can
  carry the machine's host name). The installed Chromium has no launch flag to
  limit the schemes.
- Requests of dedicated workers are reported to the filter and treated like
  requests of the page.
- Not covered: requests from popups and from shared and service workers are
  not reported to the page. The proxy only serves those for a host and port
  that was already approved (layer 1), and layer 3 stops the render.

**3. Stopping a render.** A second page in the context (popup, form target), a
shared or service worker, a WebSocket seen on the page, or a PDF document that
navigated away is a violation. The page is closed at once, the proxy drops all
connections of that render and refuses new ones, and the result is discarded.
When any render ends, its proxy is stopped and the page is emptied before the
context closes, because closing a context lifts the request filter while
scripts may still run.

**4. Fresh browser context per render.** Cookies, cache and storage are never
shared between renders.

**5. PDF documents** are written into an empty document served with a
Content-Security-Policy (no scripts, plugins, workers or connections; frames
only from `data:` and `srcdoc`), enforced by Chromium itself. JavaScript stays
disabled.

**6. Prerendered pages** lose the script APIs that open connections or pages
outside the request filter: `WebSocket`, `WebTransport`, `RTCPeerConnection`,
`Worker`, `SharedWorker`, `navigator.serviceWorker` and `window.open`. Our
frontends use none of them while prerendering. A script can get some of these
back (for example from a frame it creates), so this is a convenience layer:
layers 1 and 3 do not depend on it.

**7. Prerender URLs** must be `https` on the default port, without credentials,
and addressed by name.

**8. Prerendered documents must come from our own web servers.** For every
top-level navigation of the render (each redirect hop, the document, and any
document the page navigates itself to), all addresses the proxy connected to
for that host must be in `PRERENDER_ALLOWED_SERVER_IPS`. The hostname does not
matter, so custom domains keep working. A navigation the proxy never connected
for is refused. Subresources are not limited to these servers: pages load
public assets and call the API.

`PRERENDER_ALLOWED_SERVER_IPS` is a list of IP addresses, CIDR ranges or
`start-end` ranges (IPv4 and IPv6). It must contain every address on which the
renderer reaches the web servers that serve the dashboard, registration and
webshop frontends, custom domains included: their public IPv4 and IPv6
addresses, floating IPs, and their private addresses if traffic is routed
internally. A listed private address passes the destination policy only for
https on port 443, so other services on that machine stay unreachable.
**Prerendering is disabled until this is set**: outside development every
request is refused with 403 `prerender_disabled` and the missing setting is
reported once per process. In development the default is loopback, and loopback
is also allowed as a destination there.

Refused prerender requests return 403 (`prerender_disabled`, `invalid_url` or
`blocked_destination`), are not retried and are never cached. The status is 403
because the web server serves the normal client-rendered page when the renderer
answers 403 or 5xx, so a crawler never receives the refusal. A main document
whose name does not resolve is retried like any other failure. A blocked
subresource only fails that resource.

**Callers.** `/prerender` is meant to be called by our own web servers only.
That is enforced outside this service by the web server rule that forwards
crawler requests, and here by the trusted IP list (`TrustedIPWhitelist`), a
third-party list of crawler addresses. Neither proves that a request came from
our web servers. As a second layer the HTTP server rejects request targets that
are not a path (`a://x/v1/prerender`, absolute URLs, `*`) with 400, because a
proxy in front can read those differently than the router does.

**The browser itself.** Only render contexts use a render proxy. The browser's
own default context, which no render uses, would otherwise request Google hosts
(`www.google.com`, `clients2.google.com`) directly. Chromium is therefore
started with a proxy on a loopback port where nothing listens and with name
resolution switched off; each render context replaces that proxy with its own.
With these flags the browser was seen to open no TCP connection of its own and
to send no DNS query. What remained in its network log is one UDP socket
connected to a public DNS address (`2001:4860:4860::8888`), which looks like
Chromium's check for IPv6 connectivity.

**Still open.** Run the renderer behind an egress firewall that denies internal
ranges: the layers above are all inside the renderer process and Chromium. A
Chromium sandbox escape is outside their reach.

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
