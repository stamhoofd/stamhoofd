import type { PutObjectCommand, PutObjectCommandOutput, S3Client } from '@aws-sdk/client-s3';
import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';

const tracer = trace.getTracer('@stamhoofd/node-s3');

type PutAttributes = {
    'retry.count'?: number;
    'http.response.status_code'?: number;
    'error.type'?: 'http_status' | 'timeout' | 'provider';
};

/** Extracts only a valid HTTP status and a retry count capped at nine from SDK metadata. */
function getMetadataAttributes(metadata: PutObjectCommandOutput['$metadata']): PutAttributes {
    const { attempts, httpStatusCode } = metadata;
    const attributes: PutAttributes = {};

    if (attempts !== undefined && Number.isSafeInteger(attempts) && attempts >= 1) {
        attributes['retry.count'] = Math.min(attempts - 1, 9);
    }
    if (
        httpStatusCode !== undefined &&
        Number.isInteger(httpStatusCode) &&
        httpStatusCode >= 100 &&
        httpStatusCode <= 599
    ) {
        attributes['http.response.status_code'] = httpStatusCode;
        if (httpStatusCode >= 400) {
            attributes['error.type'] = 'http_status';
        }
    }
    return attributes;
}

/** Classifies a rejection without reading its message; inaccessible metadata falls back to a provider error. */
function getErrorAttributes(error: unknown): PutAttributes {
    let attributes: PutAttributes = {};
    try {
        if (error === null || (typeof error !== 'object' && typeof error !== 'function')) {
            return { 'error.type': 'provider' };
        }

        const metadata = '$metadata' in error ? error.$metadata : undefined;
        if (metadata !== null && (typeof metadata === 'object' || typeof metadata === 'function')) {
            const attempts = 'attempts' in metadata ? metadata.attempts : undefined;
            const httpStatusCode =
                'httpStatusCode' in metadata ? metadata.httpStatusCode : undefined;
            attributes = getMetadataAttributes({
                attempts: typeof attempts === 'number' ? attempts : undefined,
                httpStatusCode: typeof httpStatusCode === 'number' ? httpStatusCode : undefined,
            });
            if (attributes['error.type']) {
                return attributes;
            }
        }

        if (
            ('name' in error && error.name === 'TimeoutError') ||
            ('code' in error && error.code === 'ETIMEDOUT')
        ) {
            return { ...attributes, 'error.type': 'timeout' };
        }
    } catch {
        // Reading optional metadata must not replace an arbitrary SDK rejection.
    }
    return { ...attributes, 'error.type': 'provider' };
}

/** Traces one SDK PUT, including retries performed by the SDK. */
export async function putObject(
    client: S3Client,
    command: PutObjectCommand,
): Promise<PutObjectCommandOutput> {
    return tracer.startActiveSpan('storage.put', { kind: SpanKind.CLIENT }, async (span) => {
        try {
            const result = await client.send(command);
            if (span.isRecording()) {
                const attributes = getMetadataAttributes(result.$metadata);
                span.setAttributes(attributes);
                if (attributes['error.type']) {
                    span.setStatus({ code: SpanStatusCode.ERROR });
                }
            }
            return result;
        } catch (error) {
            if (span.isRecording()) {
                span.setAttributes(getErrorAttributes(error));
                span.setStatus({ code: SpanStatusCode.ERROR });
            }
            throw error;
        } finally {
            span.end();
        }
    });
}
