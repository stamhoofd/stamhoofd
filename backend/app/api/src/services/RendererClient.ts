import type { Span } from '@opentelemetry/api';
import { logs, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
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

/** Sends the render request only to the configured renderer, without redirects. */
export async function requestRenderedPdf(url: URL, form: FormData, signal: AbortSignal) {
    /** Classifies HTTP and transport failures on the client span. */
    const post = async (span: Span) => {
        let failure = 'transport';
        try {
            const response = await fetch(url, {
                method: 'POST',
                body: form,
                signal,
                redirect: 'error',
            });
            span.setAttribute('http.response.status_code', response.status);
            if (response.status === 200) {
                return Buffer.from(await response.arrayBuffer());
            }

            failure = 'http_status';
            await response.body?.cancel().catch(() => {});
            void reportException({
                error: new Error('PDF renderer returned an unsuccessful status'),
                boundary: 'backend.renderer.pdf_http_failure',
                logger,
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
