import type { Breadcrumb, ErrorEvent, StackFrame, Transport } from '@sentry/core';
import { errorDiagnostics } from './errorDiagnostics.js';

const MAX_EXCEPTION_FRAMES = 20;

// SMTP and browser diagnostics can contain recipient addresses and complete URLs.
const safeMessages = new Map([
    ['backend.email.delivery', 'SMTP delivery failed'],
    ['backend.renderer.prerender', 'Prerender failed'],
    ['backend.renderer.pdf', 'PDF rendering failed'],
]);

/** Build or runtime configuration supplied by the deployment, never by the request or tenant. */
export type ExceptionDeployment = {
    dsn?: string;
    browserOrigin?: string;
    environment?: string;
    release?: string;
    brand?: string;
    service?: string;
};
/** A log that led up to the exception. `data` only holds fields that are safe to send. */
export type ExceptionBreadcrumb = Pick<
    Breadcrumb,
    'timestamp' | 'level' | 'category' | 'message' | 'data'
>;
/** Look up an exact SDK frame filename and return its release debug ID, or omit the frame. */
export type ExceptionArtifacts = (file: string) => string | undefined;

/**
 * Describe a renderer failure without its message: the code and system call of a filesystem or
 * socket error, the network error of Chromium, or else the type of the error.
 */
function rendererFailureReason(error: Error): string | undefined {
    const { code, syscall } = error as Error & { code?: unknown; syscall?: unknown };
    if (typeof code === 'string' && /^E[A-Z0-9]{2,20}$/.test(code)) {
        return typeof syscall === 'string' && /^[a-z]{2,20}$/.test(syscall)
            ? `${code} (${syscall})`
            : code;
    }
    const networkError = /\bnet::ERR_[A-Z0-9_]{1,60}\b/.exec(error.message)?.[0];
    return networkError ?? (error.name === 'Error' ? undefined : error.name);
}

/** The error message as sent to Better Stack, without the values and addresses that some libraries add. */
export function exceptionMessage(error: Error, boundary: string): string {
    // MySQL includes SQL fragments and conflicting values in the exception message.
    if ('sqlMessage' in error || 'sql' in error || 'sqlState' in error) {
        return errorDiagnostics(error).code ?? 'Database operation failed';
    }
    const safeMessage = safeMessages.get(boundary);
    if (safeMessage === undefined) return error.message;
    const reason = boundary.startsWith('backend.renderer.')
        ? rendererFailureReason(error)
        : undefined;
    return reason ? `${safeMessage}: ${reason}` : safeMessage;
}

function isGeneratedPosition(value: number | undefined): value is number {
    return value !== undefined && Number.isSafeInteger(value) && value > 0;
}

/**
 * Create one instance per SDK client and use it in both `beforeSend` and the transport.
 * The original error's identity handles rethrows, including frozen errors. The returned
 * SDK event's identity separately authorizes one outbound payload.
 */
export class ExceptionDelivery {
    private readonly reported = new WeakSet<Error>();
    private readonly approved = new WeakMap<object, ErrorEvent>();

    /**
     * Wrap the SDK's network transport. Only a token issued by this instance can send
     * its saved payload. SDK-internal errors may bypass `beforeSend`, and attachments
     * may be appended afterwards, so neither the SDK headers nor its items are forwarded.
     */
    transport(network: Transport): Transport {
        return {
            flush: (timeout) => network.flush(timeout),
            send: ([, items]) => {
                for (const [header, payload] of items) {
                    if (header.type !== 'event' || !payload || typeof payload !== 'object')
                        continue;
                    const event = this.approved.get(payload);
                    if (!event?.event_id) continue;
                    this.approved.delete(payload);
                    return network.send([
                        { event_id: event.event_id, sent_at: new Date().toISOString() },
                        [[{ type: 'event' }, event]],
                    ]);
                }
                return Promise.resolve({});
            },
        };
    }

    /**
     * Select the fields to send for an eligible error. `lookup` runs on SDK-parsed
     * frames; matching debug IDs and generated JS positions let the provider apply
     * private release maps without receiving the original URL or filesystem path.
     *
     * @returns A token for the SDK to pass to {@link ExceptionDelivery.transport},
     * or `null` for a repeated error or a global browser error without an owned frame.
     */
    prepareExceptionEvent({
        event,
        error,
        boundary,
        deployment,
        spanContext,
        identity,
        breadcrumbs,
        lookup,
    }: {
        event: ErrorEvent;
        error: Error;
        boundary: string;
        deployment: ExceptionDeployment;
        spanContext?: { traceId: string; spanId: string };
        /** Backend-generated pseudonyms only, never raw request or SDK user data. */
        identity?: { userId?: string; organizationId?: string };
        /** Logs of the same request, oldest first. Never the breadcrumbs the SDK collects. */
        breadcrumbs?: ExceptionBreadcrumb[];
        lookup: ExceptionArtifacts;
    }): ErrorEvent | null {
        if (this.reported.has(error)) return null;
        const type = error.name || 'Error';
        const frames: StackFrame[] = [];
        const bundles = new Map<string, string>();
        // Sentry orders frames oldest first; retain the closest application frames.
        for (const frame of (event.exception?.values?.[0]?.stacktrace?.frames ?? [])
            .slice()
            .reverse()) {
            const { filename, lineno, colno } = frame;
            if (!filename || !isGeneratedPosition(lineno) || !isGeneratedPosition(colno)) continue;
            const id = lookup(filename);
            if (!id) continue;
            const file = `app:///${id}.js`;
            bundles.set(file, id);
            frames.unshift({ filename: file, lineno, colno, in_app: true });
            if (frames.length === MAX_EXCEPTION_FRAMES) break;
        }
        const site = frames.at(-1);
        // Window handlers also catch third-party errors, so require a frame from our build.
        if (!site && boundary === 'browser.global') return null;
        const { brand, environment, release, service } = deployment;
        const safe: ErrorEvent = {
            type: undefined,
            event_id: event.event_id,
            platform: 'javascript',
            level: 'error',
            release,
            environment,
            user: identity?.userId ? { id: identity.userId } : undefined,
            tags: {
                boundary,
                brand,
                service,
                ...(identity?.organizationId && { organization: identity.organizationId }),
            },
            contexts: spanContext
                ? { trace: { trace_id: spanContext.traceId, span_id: spanContext.spanId } }
                : undefined,
            breadcrumbs: breadcrumbs?.length ? breadcrumbs : undefined,
            fingerprint: [
                environment,
                brand,
                release,
                service,
                boundary,
                type,
                ...(site ? [site.filename, `${site.lineno}:${site.colno}`] : []),
            ].filter((part): part is string => typeof part === 'string'),
            exception: {
                values: [
                    {
                        type,
                        value: exceptionMessage(error, boundary),
                        stacktrace: site ? { frames } : undefined,
                    },
                ],
            },
            debug_meta: bundles.size
                ? {
                      images: Array.from(bundles, ([code_file, debug_id]) => ({
                          type: 'sourcemap',
                          code_file,
                          debug_id,
                      })),
                  }
                : undefined,
        };
        this.reported.add(error);
        // Only this token goes back through SDK enrichment. The transport sends our saved payload.
        const token: ErrorEvent = { type: undefined, event_id: safe.event_id };
        this.approved.set(token, safe);
        return token;
    }
}
