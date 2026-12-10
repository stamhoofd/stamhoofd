/**
 * HTTP in-flight and duration metrics for Node servers and framework adapters.
 * Response completion is measured independently of tracing.
 *
 * @packageDocumentation
 */

import { durationOptions, onApplicationMeter } from '../metrics.js';
import type { Meter, MetricOptions } from '@opentelemetry/api';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { boundedMethod } from './method.js';
import { observeResponseEnd } from './response.js';

/** Creates the active-response counter and response-duration histogram. */
function instruments(meter: Meter, options: MetricOptions) {
    return {
        active: meter.createUpDownCounter('stamhoofd.http.requests.in_flight'),
        duration: meter.createHistogram('stamhoofd.http.request.duration.milliseconds', options),
    };
}

type ResolveEndpoint = (response: ServerResponse) => string | undefined;
const observedServers = new WeakSet<Server>();
let http: ReturnType<typeof instruments> | undefined;

onApplicationMeter((meter) => {
    http = meter ? instruments(meter, durationOptions) : undefined;
});

/** Resolve the endpoint at completion so a matched 404 or premature close keeps its route. */
function measureHttpResponse(
    method: string | undefined,
    response: ServerResponse,
    resolveEndpoint?: ResolveEndpoint,
): void {
    const metrics = http;
    if (!metrics) return;
    const start = performance.now();
    metrics.active.add(1);
    observeResponseEnd(response, ({ aborted, status }) => {
        metrics.active.add(-1);
        const statusClass = aborted
            ? 'aborted'
            : status >= 100 && status < 600
              ? `${Math.floor(status / 100)}xx`
              : 'other';
        metrics.duration.record(performance.now() - start, {
            method: boundedMethod(method),
            status_class: statusClass,
            ...(resolveEndpoint && { endpoint: resolveEndpoint(response) ?? 'unmatched' }),
        });
    });
}

/**
 * Initializes the idle gauge and returns a per-response observer for hosts that
 * don't expose a Node server. Returns `undefined` when metrics are disabled.
 */
export function observeHttpResponses(): typeof measureHttpResponse | undefined {
    if (!http) return;
    http.active.add(0);
    return measureHttpResponse;
}

/**
 * Attach before the listener serves traffic. Supply a resolver for servers with
 * named endpoints. It must return a stable name from the router, never a request path.
 * An undefined result means no route matched. Hosts without a resolver omit the label.
 * The first registration with metrics enabled sets the resolver for this server.
 */
export function observeHttpServer(
    server: Server | undefined,
    resolveEndpoint?: ResolveEndpoint,
): void {
    if (!server || observedServers.has(server) || !observeHttpResponses()) return;
    observedServers.add(server);
    server.prependListener('request', (req: IncomingMessage, res: ServerResponse) => {
        measureHttpResponse(req.method, res, resolveEndpoint);
    });
}
