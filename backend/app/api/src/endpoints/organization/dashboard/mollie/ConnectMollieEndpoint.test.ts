import { Request } from '@stamhoofd/node-endpoints';
import { MollieToken, Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    MollieOnboarding,
    MollieStatus,
    PayconiqAccount,
    Permissions,
} from '@stamhoofd/structures';
import { MollieRequiredScopes } from '@stamhoofd/structures/MollieScopes.js';
import { TestUtils } from '@stamhoofd/test-utils';

import { MollieMocker } from '../../../../../tests/helpers/MollieMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { ConnectMollieEndpoint } from './ConnectMollieEndpoint.js';

describe('Endpoint.ConnectMollie', () => {
    const endpoint = new ConnectMollieEndpoint();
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

    async function connect(
        mollieOnboarding: MollieOnboarding | null = null,
        beforeAnswer?: (organizationId: string) => Promise<void>,
    ) {
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.mollieOnboarding = mollieOnboarding;
        await organization.save();
        if (beforeAnswer) {
            mollieMocker.beforeAnswer = () => beforeAnswer(organization.id);
        }
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);

        const request = Request.buildJson('POST', '/mollie/connect', organization.getApiHost(), {
            code: 'auth_code_test',
        });
        request.headers.authorization = 'Bearer ' + token.accessToken;
        const response = await testServer.test(endpoint, request);

        return { organization, response };
    }

    test('The granted scopes are stored on the token', async () => {
        const { organization, response } = await connect();

        const mollieToken = await MollieToken.getTokenFor(organization.id);
        expect(mollieToken?.scopes).toEqual(MollieRequiredScopes);
        expect(mollieToken?.missingScopes).toEqual([]);
        expect(response.body.privateMeta?.mollieOnboarding?.missingScopes).toEqual([]);
    });

    test('Stays connected when Mollie does not return the status', async () => {
        mollieMocker.unavailableResources.add('onboarding');
        const { organization } = await connect();

        const saved = (await Organization.getByID(organization.id))!;
        expect(saved.privateMeta.mollieOnboarding).not.toBeNull();
    });

    test('Can still receive payments when Mollie does not return the status after reconnecting', async () => {
        mollieMocker.unavailableResources.add('onboarding');
        const { organization } = await connect(
            MollieOnboarding.create({
                canReceivePayments: true,
                status: MollieStatus.Completed,
                missingScopes: ['balances.read'],
            }),
        );

        const { mollieOnboarding } = (await Organization.getByID(organization.id))!.privateMeta;
        expect(mollieOnboarding?.canReceivePayments).toBe(true);
        expect(mollieOnboarding?.missingScopes).toEqual([]);
    });

    test('Keeps what was saved while Mollie was answering', async () => {
        const { organization } = await connect(null, async (id) => {
            const updated = (await Organization.getByID(id))!;
            updated.privateMeta.payconiqAccounts = [PayconiqAccount.create({ apiKey: 'key' })];
            await updated.save();
        });

        const { privateMeta } = (await Organization.getByID(organization.id))!;
        expect(privateMeta.payconiqAccounts).toHaveLength(1);
        expect(privateMeta.mollieOnboarding).not.toBeNull();
    });

    test('A connection that was granted fewer scopes reports the missing ones', async () => {
        mollieMocker.oauthScopes = MollieRequiredScopes.filter((s) => s !== 'balances.read');

        const { organization, response } = await connect();

        const mollieToken = await MollieToken.getTokenFor(organization.id);
        expect(mollieToken?.missingScopes).toEqual(['balances.read']);
        expect(response.body.privateMeta?.mollieOnboarding?.missingScopes).toEqual([
            'balances.read',
        ]);
    });
});
