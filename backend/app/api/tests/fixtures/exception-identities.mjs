import { logs } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { exceptionRequest } from '@stamhoofd/node-application';
import { mock } from 'node:test';

const logger = logs.getLogger('@stamhoofd/backend');
const visitor = { ip: '203.0.113.7', userAgent: 'canary-browser' };
const account = { userId: 'canary-account', organizationId: 'canary-organization' };

async function report(label, identity) {
    await exceptionRequest.run({ getIdentity: () => identity }, async () => {
        await Promise.resolve();
        await reportException({ boundary: 'backend.request', error: new Error(label), logger });
    });
}

export default {
    name: 'api',
    async start() {
        mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T23:59:59Z') });
        await Promise.all([
            report('signed in', account),
            report('visitor', visitor),
            report('same visitor', visitor),
            report('other browser', { ...visitor, userAgent: 'canary-other' }),
            report('unknown', { ...visitor, ip: '?' }),
        ]);
        mock.timers.tick(1000);
        await report('tomorrow', visitor);
        await report('same account', { ...account, ...visitor });
        throw new Error('shutdown');
    },
};
