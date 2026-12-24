import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import {
    CountFilteredRequest,
    LimitedFilteredRequest,
    PaymentProvider,
    Permissions,
    SortItemDirection,
} from '@stamhoofd/structures';
import { STExpect } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { SettlementService } from '../../../../services/SettlementService.js';
import { GetSettlementsCountEndpoint } from './GetSettlementsCountEndpoint.js';
import { GetSettlementsEndpoint } from './GetSettlementsEndpoint.js';

describe('Endpoint.GetSettlements', () => {
    const endpoint = new GetSettlementsEndpoint();
    const countEndpoint = new GetSettlementsCountEndpoint();

    let organization: Organization;
    let token: Token;

    const createOrganization = async ({ featureFlag = true } = {}) => {
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.featureFlags = featureFlag ? ['settlements'] : [];
        await organization.save();
        return organization;
    };

    const createToken = async (organization: Organization, level = PermissionLevel.Full) => {
        const user = await new UserFactory({
            organization,
            permissions: level === PermissionLevel.None ? null : Permissions.create({ level }),
        }).create();
        return await SessionService.createSession(user);
    };

    const createSettlement = async (
        organization: Organization,
        reference: string,
        settledAt: Date,
        { amount = 10_0000, provider = PaymentProvider.Mollie } = {},
    ) => {
        return await SettlementService.upsertSettlement({
            provider,
            externalId: 'stl_' + uuidv4(),
            organizationId: organization.id,
            reference,
            amount,
            settledAt,
        });
    };

    const get = async (query: LimitedFilteredRequest, { as = token, of = organization } = {}) => {
        const request = Request.get({
            path: '/settlements',
            host: of.getApiHost(),
            query,
            headers: { authorization: 'Bearer ' + as.accessToken },
        });
        return await testServer.test(endpoint, request);
    };

    const count = async (
        { filter }: { filter?: StamhoofdFilter } = {},
        { as = token, of = organization } = {},
    ) => {
        const request = Request.get({
            path: '/settlements/count',
            host: of.getApiHost(),
            query: new CountFilteredRequest({ filter: filter ?? null }),
            headers: { authorization: 'Bearer ' + as.accessToken },
        });
        return await testServer.test(countEndpoint, request);
    };

    const list = async (
        query: {
            filter?: StamhoofdFilter;
            search?: string;
            limit?: number;
        } = {},
        { as = token, of = organization }: { as?: Token; of?: Organization } = {},
    ) => {
        return await get(
            new LimitedFilteredRequest({
                filter: query.filter ?? null,
                search: query.search,
                limit: query.limit ?? 100,
                sort: [
                    { key: 'settledAt', order: SortItemDirection.DESC },
                    { key: 'id', order: SortItemDirection.ASC },
                ],
            }),
            { as, of },
        );
    };

    const references = async (query: Parameters<typeof list>[0]) => {
        return (await list(query)).body.results.map((settlement) => settlement.reference);
    };

    beforeAll(async () => {
        organization = await createOrganization();
        token = await createToken(organization);

        await createSettlement(organization, 'first', new Date(Date.UTC(2026, 0, 1, 12)));
        await createSettlement(organization, 'third', new Date(Date.UTC(2026, 2, 1, 12)), {
            amount: 30_0000,
        });
        await createSettlement(organization, 'second', new Date(Date.UTC(2026, 1, 1, 12)), {
            amount: -5_0000,
            provider: PaymentProvider.Stripe,
        });

        await createSettlement(await createOrganization(), 'other', new Date());
    });

    test('Lists only the payouts of the organization, newest first', async () => {
        expect(await references({})).toEqual(['third', 'second', 'first']);
    });

    test('Continues with the next page where the previous one ended', async () => {
        const first = await list({ limit: 2 });
        expect(first.body.results.map((s) => s.reference)).toEqual(['third', 'second']);

        const second = await get(first.body.next!);
        expect(second.body.results.map((s) => s.reference)).toEqual(['first']);
        expect(second.body.next).toBeUndefined();
    });

    test.each<{ name: string; filter: StamhoofdFilter; expected: string[] }>([
        {
            name: 'provider',
            filter: { provider: { $in: [PaymentProvider.Stripe] } },
            expected: ['second'],
        },
        {
            name: 'date',
            filter: { settledAt: { $gte: new Date(Date.UTC(2026, 1, 1)) } },
            expected: ['third', 'second'],
        },
        { name: 'amount', filter: { amount: { $lt: 10_0000 } }, expected: ['second'] },
        {
            name: 'reference',
            filter: { reference: { $contains: 'ir' } },
            expected: ['third', 'first'],
        },
    ])('Filters on $name', async ({ filter, expected }) => {
        expect(await references({ filter })).toEqual(expected);

        expect((await count({ filter })).body.count).toBe(expected.length);
    });

    test('Searches in the reference', async () => {
        expect(await references({ search: 'seco' })).toEqual(['second']);
    });

    test('A filter can not reach the payouts of another organization', async () => {
        expect(await references({ filter: { reference: 'other' } })).toEqual([]);
    });

    test('A user without access to the finances can not list payouts', async () => {
        const as = await createToken(organization, PermissionLevel.None);
        const error = STExpect.simpleError({ code: 'permission_denied' });
        await expect(list({}, { as })).rejects.toThrow(error);
        await expect(count({}, { as })).rejects.toThrow(error);
    });

    test('Payouts are not available without the feature flag', async () => {
        const of = await createOrganization({ featureFlag: false });
        const as = await createToken(of);
        const error = STExpect.simpleError({ code: 'not_available' });
        await expect(list({}, { as, of })).rejects.toThrow(error);
        await expect(count({}, { as, of })).rejects.toThrow(error);
    });

    test('Refuses a limit above the maximum', async () => {
        await expect(list({ limit: 101 })).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'limit' }),
        );
    });
});
