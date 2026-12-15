import { ExceptionDelivery, shouldReportError, setExceptionReporter } from '@stamhoofd/common-errors';
import type { ExceptionArtifacts, ExceptionDeployment } from '@stamhoofd/common-errors';
import { globalHandlersIntegration, init, makeFetchTransport, vueIntegration } from '@sentry/vue';
import type { App } from 'vue';

/**
 * Install explicit and automatic capture only on the configured top-level browser origin.
 * Explicit reports carry their capture boundary; Vue and window reports infer it from
 * the SDK mechanism. All three use the same per-client event filter and transport.
 */
export function configureVueExceptions(app: App, config: ExceptionDeployment, lookup: ExceptionArtifacts): ReturnType<typeof init> {
    if (!config.dsn || window.top !== window || window.origin === 'null'
        || window.origin !== config.browserOrigin || location.origin !== config.browserOrigin) return;
    const delivery = new ExceptionDelivery();
    const client = init({
        app,
        dsn: config.dsn,
        release: config.release,
        environment: config.environment,
        defaultIntegrations: false,
        integrations: [vueIntegration({ attachProps: false }), globalHandlersIntegration()],
        sendClientReports: false,
        transport: options => delivery.transport(makeFetchTransport(options)),
        transportOptions: { fetchOptions: { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' } },
        beforeSend(event, hint) {
            const explicit: unknown = hint.data?.boundary;
            const error = hint.originalException;
            if (!(error instanceof Error) || (typeof explicit !== 'string' && !shouldReportError(error))) return null;
            const boundary = typeof explicit === 'string'
                ? explicit
                : hint.mechanism?.type === 'auto.function.vue.error_handler' ? 'browser.vue' : 'browser.global';
            return delivery.prepareExceptionEvent({ event, error, boundary, deployment: config, lookup });
        },
    });
    if (client?.getDsn()) {
        setExceptionReporter((boundary, error) => {
            const eventId = client.captureException(error, { originalException: error, data: { boundary } });
            return { eventId };
        });
    }
    return client;
}
