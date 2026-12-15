import type { Span } from '@opentelemetry/api';
import {
    isSpanContextValid,
    logs,
    SeverityNumber,
    SpanKind,
    SpanStatusCode,
    TraceFlags,
    trace,
} from '@opentelemetry/api';
import { signInternal } from '@stamhoofd/backend-env';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { Version } from '@stamhoofd/structures';
import type { BackendEnvironment } from '@stamhoofd/types/Environment';

const tracer = trace.getTracer('@stamhoofd/backend');
const logger = logs.getLogger('@stamhoofd/backend');

/** Builds the versioned PDF endpoint from a configured authority, using HTTP only in development. */
export function rendererPostUrl(
    configuration: Pick<
        BackendEnvironment,
        'domains' | 'environment' | 'RENDERER_INTERNAL_AUTHORITY'
    >,
) {
    const authority =
        configuration.RENDERER_INTERNAL_AUTHORITY ?? configuration.domains.rendererApi;
    if (!authority || /[\s\\/?#@]/u.test(authority)) {
        throw new Error('Invalid renderer authority');
    }
    // The configured development route is served over HTTP.
    const protocol = configuration.environment === 'development' ? 'http' : 'https';
    return new URL(`/v${Version}/html-to-pdf`, `${protocol}://${authority}`);
}

/** Sends the grant and sampled client context only to the configured renderer, without redirects. */
export async function requestRenderedPdf(
    url: URL,
    form: FormData,
    grant: string,
    signal: AbortSignal,
) {
    /** Signs eligible sampled context and classifies HTTP and transport failures on the client span. */
    const post = async (span: Span) => {
        let failure = 'transport';
        try {
            const headers = new Headers();
            const parent = span.spanContext();
            if (
                isSpanContextValid(parent) &&
                parent.traceFlags & TraceFlags.SAMPLED &&
                (url.protocol === 'https:' ||
                    url.hostname === '127.0.0.1' ||
                    url.hostname === '[::1]')
            ) {
                const traceparent = `00-${parent.traceId}-${parent.spanId}-01`;
                headers.set('traceparent', traceparent);
                headers.set(
                    'x-stam-render-trace',
                    signInternal('renderer-trace-v1', grant, traceparent),
                );
            }

            const response = await fetch(url, {
                method: 'POST',
                body: form,
                signal,
                headers,
                redirect: 'error',
            });
            span.setAttribute('http.response.status_code', response.status);
            if (response.status === 200) {
                return Buffer.from(await response.arrayBuffer());
            }

            failure = 'http_status';
            await response.body?.cancel().catch(() => {});
            void reportException(
                'backend.renderer.pdf_http_failure',
                new Error('PDF renderer returned an unsuccessful status'),
            );
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Failed to generate invoice PDF. Non 200 statuscode',
                attributes: { 'http.response.status_code': response.status },
            });
            throw new SimpleError({
                code: 'pdf_creation_timeout',
                message: 'Failed to generate invoice PDF',
                human: $t('%ZgV'),
            });
        } catch (error) {
            span.setAttribute(
                'error.type',
                failure === 'transport' && signal.aborted ? 'timeout' : failure,
            );
            span.setStatus({ code: SpanStatusCode.ERROR });
            throw error;
        } finally {
            span.end();
        }
    };

    return tracer.startActiveSpan(
        'http.client.renderer',
        {
            kind: SpanKind.CLIENT,
            attributes: { 'http.request.method': 'POST' },
        },
        post,
    );
}
