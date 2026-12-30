import { isSpanContextValid, SeverityNumber, trace } from '@opentelemetry/api';
import { ExceptionDelivery, setExceptionReporter } from '@stamhoofd/common-errors';
import { exceptionRequest } from '@stamhoofd/node-application';
import { NodeClient, Scope, defaultStackParser, makeNodeTransport } from '@sentry/node';
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { currentBreadcrumbs } from './breadcrumbs.js';

function requestIdentity(key: string | undefined, brand: string, environment: string) {
    if (!key) return;
    const identity = exceptionRequest.getStore()?.getIdentity?.();
    if (!identity) return;
    const hash = (...parts: string[]) =>
        createHmac('sha256', key)
            .update(JSON.stringify([brand, environment, ...parts]))
            .digest('hex');
    const { userId, organizationId, ip, userAgent } = identity;
    let visitor: string | undefined;
    if (userId) {
        visitor = 'user:' + hash('user', userId);
    } else if (ip && isIP(ip) && userAgent) {
        const day = new Date().toISOString().slice(0, 10);
        visitor = 'anonymous:' + hash('anonymous', day, ip, userAgent);
    }
    return {
        userId: visitor,
        organizationId: organizationId && hash('organization', organizationId),
    };
}

/**
 * Install a standalone SDK client without taking over process handlers or tracing.
 * Migration, seed and shutdown failures wait up to one second for delivery because the
 * command exits or the API may be shutting down. Request reporting stays asynchronous.
 *
 * @param service - Trusted deployment label, or `backend-runner` before module import.
 * @returns A setter for the loaded application's service name, or nothing if disabled.
 */
export function configureBackendExceptions(service: string): ((name: string) => void) | undefined {
    const dsn = process.env.STAM_ERRORS_DSN?.trim();
    const key = process.env.STAM_ERRORS_HMAC_KEY?.trim();
    const deployment = {
        service,
        brand: process.env.STAM_ERRORS_BRAND?.trim(),
        release: process.env.STAM_ERRORS_RELEASE?.trim(),
        environment: process.env.STAM_ERRORS_ENVIRONMENT?.trim(),
    };
    if (!dsn || !deployment.brand || !deployment.release || !deployment.environment) {
        const missing = [
            'STAM_ERRORS_DSN',
            'STAM_ERRORS_BRAND',
            'STAM_ERRORS_RELEASE',
            'STAM_ERRORS_ENVIRONMENT',
        ].filter((name) => !process.env[name]?.trim());
        process.stderr.write(
            `Application exception delivery is disabled. Missing settings: ${missing.join(', ')}.\n`,
        );
        return;
    }
    const { brand, environment } = deployment;
    // A standalone client leaves our OpenTelemetry provider and process handlers untouched.
    const delivery = new ExceptionDelivery();
    const client = new NodeClient({
        dsn,
        ...deployment,
        integrations: [],
        sendClientReports: false,
        transport: (options) => delivery.transport(makeNodeTransport(options)),
        stackParser: defaultStackParser,
        beforeSend(event, hint) {
            const boundary: unknown = hint.data?.boundary;
            if (typeof boundary !== 'string' || !(hint.originalException instanceof Error))
                return null;
            const span = trace.getActiveSpan()?.spanContext();
            return delivery.prepareExceptionEvent({
                event,
                error: hint.originalException,
                boundary,
                deployment,
                identity: requestIdentity(key, brand, environment),
                spanContext: span && isSpanContextValid(span) ? span : undefined,
                breadcrumbs: currentBreadcrumbs(),
                lookup: (file) => {
                    const sourceMapEntry = event.debug_meta?.images?.find(
                        (image) => image.type === 'sourcemap' && image.code_file === file,
                    );
                    const id = sourceMapEntry?.debug_id;
                    if (id && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
                        return id;
                    }
                },
            });
        },
    });
    if (!client.getDsn()) return;
    const scope = new Scope();
    scope.setClient(client);
    setExceptionReporter(
        (boundary, error) => {
            // A handled exception may leave the enclosing operation successful.
            trace.getActiveSpan()?.setAttribute('stamhoofd.exception.reported', true);
            return scope.captureException(error, { data: { boundary } });
        },
        (boundary, severity) => {
            if (
                // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Fatal reports need to flush before process exit.
                severity >= SeverityNumber.FATAL ||
                boundary === 'backend.shutdown' ||
                boundary === 'backend.migration' ||
                boundary === 'backend.seed'
            )
                return client.flush(1000);
            return undefined;
        },
    );
    return (name: string) => {
        deployment.service = name;
    };
}
