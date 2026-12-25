import { OrganizationFactory, OrganizationRegistrationPeriod } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import { startPair } from './pair.js';

test.each(['autocommit', 'transaction'])(
    'both APIs return the same organization period (%s)',
    async (mode) => {
        const organization = await new OrganizationFactory({}).create();
        const request = Request.buildJson('GET', '/organization', organization.getApiHost());
        const { a, b } = await startPair(
            new URL(`./organization-period.ts?${mode}`, import.meta.url),
        );

        const first = a.request(request);
        const paused = await a.waitFor('before organization period insert');
        const second = await b.request(request);
        paused.release();
        const resumed = await first;

        const periods = await OrganizationRegistrationPeriod.select()
            .where('organizationId', organization.id)
            .andWhere('periodId', organization.periodId)
            .fetch();
        expect(periods).toHaveLength(1);
        const expected = {
            status: 200,
            body: { id: organization.id, period: { id: periods[0].id } },
        };
        expect(second).toMatchObject(expected);
        expect(resumed).toMatchObject(expected);
    },
    30_000,
);
