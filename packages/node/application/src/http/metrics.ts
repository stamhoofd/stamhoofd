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

type ResolveOperationFamily = (response: ServerResponse) => string;
const observedServers = new WeakSet<Server>();
let http: ReturnType<typeof instruments> | undefined;

onApplicationMeter((meter) => {
    http = meter ? instruments(meter, durationOptions) : undefined;
});

/** Observe the final wire status or a premature close and any bounded operation family. */
function measureHttpResponse(
    method: string | undefined,
    response: ServerResponse,
    resolveOperationFamily?: ResolveOperationFamily,
) {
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
            ...(resolveOperationFamily && { operation_family: resolveOperationFamily(response) }),
        });
    });
}

/**
 * Initializes the idle gauge and returns a per-response observer for hosts that
 * don't expose a Node server. Returns `undefined` when metrics are disabled.
 */
export function observeHttpResponses() {
    if (!http) return;
    http.active.add(0);
    return measureHttpResponse;
}

/**
 * Attach before the listener serves traffic. Resolve the optional operation family at
 * response completion, from trusted routing metadata and a fixed set of labels.
 */
export function observeHttpServer(
    server: Server | undefined,
    resolveOperationFamily?: ResolveOperationFamily,
) {
    if (!server || observedServers.has(server) || !observeHttpResponses()) return;
    observedServers.add(server);
    server.prependListener('request', (req: IncomingMessage, res: ServerResponse) => {
        measureHttpResponse(req.method, res, resolveOperationFamily);
    });
}
