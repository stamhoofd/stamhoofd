import { Request } from '@stamhoofd/node-endpoints';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { CheckMollieResponse } from '@stamhoofd/structures';
import { Permissions } from '@stamhoofd/structures';
import { MollieRequiredScopes } from '@stamhoofd/structures/MollieScopes.js';
import { TestUtils } from '@stamhoofd/test-utils';

import { MollieMocker } from '../../../../../tests/helpers/MollieMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { MollieService } from '../../../../services/MollieService.js';
import { SessionService } from '../../../../services/SessionService.js';
import { CheckMollieEndpoint } from './CheckMollieEndpoint.js';

describe('Endpoint.CheckMollie', () => {
    const endpoint = new CheckMollieEndpoint();
    let mollieMocker: MollieMocker;

    beforeAll(() => {
        mollieMocker = new MollieMocker();
        mollieMocker.start();
    });

    afterAll(() => {
        mollieMocker.stop();
    });

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
        mollieMocker.reset();
    });

    async function check(scopes: string[] | null) {
        const organization = await new OrganizationFactory({}).create();
        await mollieMocker.setupToken(organization, { scopes });
        MollieService.clearCache(organization.id);

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);

        const request = Request.buildJson('POST', '/mollie/check', organization.getApiHost());
        request.headers.authorization = 'Bearer ' + token.accessToken;
        const response = await testServer.test(endpoint, request);

        return response.body as CheckMollieResponse;
    }

    test('A token with every required scope has none missing', async () => {
        const body = await check(MollieRequiredScopes);
        expect(body.organization.privateMeta?.mollieOnboarding?.missingScopes).toEqual([]);
    });

    test('A token connected without the balances scope has to be reconnected', async () => {
        const body = await check(MollieRequiredScopes.filter((s) => s !== 'balances.read'));
        expect(body.organization.privateMeta?.mollieOnboarding?.missingScopes).toEqual([
            'balances.read',
        ]);
    });

    test('A token with unknown scopes is treated as missing all of them', async () => {
        const body = await check(null);
        expect(body.organization.privateMeta?.mollieOnboarding?.missingScopes).toEqual(
            MollieRequiredScopes,
        );
    });

    test('Returns the account with the IBAN and the balance that still has to be paid out', async () => {
        mollieMocker.primaryBalance = {
            availableAmount: { currency: 'EUR', value: '400.10' },
            pendingAmount: { currency: 'EUR', value: '21.45' },
        };
        const { account } = await check(MollieRequiredScopes);

        expect(account).toMatchObject({
            id: 'org_1234567',
            name: 'Demovereniging',
            iban: 'BE68 5390 0754 7034',
            // 4 decimals
            waitingAmount: 421_5500,
        });
    });

    test('Returns the account without a bank account when Mollie has none yet', async () => {
        mollieMocker.primaryBalance = { transferDestination: null };
        const { account } = await check(MollieRequiredScopes);

        expect(account).toMatchObject({ id: 'org_1234567', iban: null, waitingAmount: 0 });
    });

    test('Returns the account without a balance when the token has no balances scope', async () => {
        const { account } = await check(MollieRequiredScopes.filter((s) => s !== 'balances.read'));

        expect(account).toMatchObject({ id: 'org_1234567', iban: null, waitingAmount: null });
    });

    test('Still returns the status when Mollie does not return the account', async () => {
        mollieMocker.primaryBalance = { id: null };
        const body = await check(MollieRequiredScopes);

        expect(body.account).toBeNull();
        expect(body.organization.privateMeta?.mollieOnboarding?.canReceivePayments).toBe(true);
    });
});
