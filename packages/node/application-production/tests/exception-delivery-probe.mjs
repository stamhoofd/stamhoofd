import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { context, ROOT_CONTEXT, trace, TraceFlags } from '@opentelemetry/api';

import { getIsolationScope } from '@sentry/node';
import { configureBackendExceptions } from '../dist/exception-delivery.js';

const base = {
    dsn: 'https://fixture@fixture.eu-test.betterstackdata.com/123',
    release: 'a'.repeat(40),
    brand: 'fixture',
    environment: 'staging',
    service: 'api',
};
const owned = 'https://example.invalid/canary-deployment/assets/entry.js';
globalThis._sentryDebugIds = {
    [`Error\n at debugId (${owned}:1:1)`]: '84ef940a-247c-421a-a31c-e65c08aa6254',
};
export default {
    name: 'api',
    async start() {
        const isolation = getIsolationScope();
        isolation.addAttachment({ filename: 'canary.txt', data: 'attachment-canary' });
        let failed = false;
        isolation.addEventProcessor((event) => {
            if (!failed) {
                failed = true;
                throw new Error('processor-canary');
            }
            return event;
        });
        await reportException('backend.request', new Error('trigger-canary'));
        if (!failed) throw new Error('Expected a processing failure');
        for (const config of [
            base,
            { ...base, brand: 'other' },
            { ...base, environment: 'production' },
            { ...base, release: 'b'.repeat(40) },
        ]) {
            process.env.STAM_ERRORS_BRAND = config.brand;
            process.env.STAM_ERRORS_ENVIRONMENT = config.environment;
            process.env.STAM_ERRORS_RELEASE = config.release;
            configureBackendExceptions(config.service);
            for (const n of [1, 2]) {
                const defect = new TypeError('canary-member', { cause: new Error('canary-key') });
                defect.stack = `TypeError: canary-member\n at defect (${owned}:${n}:7)\n at other (https://example.invalid/?health=canary:1:1)`;
                Object.freeze(defect);
                const request = trace.setSpanContext(ROOT_CONTEXT, {
                    traceId: String(n).repeat(32),
                    spanId: String(n).repeat(16),
                    traceFlags: TraceFlags.SAMPLED,
                });
                await context.with(request, () => reportException('backend.request', defect));
                await reportException('backend.request', defect); // framework rethrow
            }
            await reportException(
                'backend.request',
                new SimpleError({ code: 'canary', message: 'canary' }),
            );
        }
        void Promise.reject(new Error('canary-fatal'));
    },
};
