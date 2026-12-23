import { Request } from '@stamhoofd/node-endpoints';
import { MollieToken, Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { CheckMollieResponse } from '@stamhoofd/structures';
import {
    MollieOnboarding,
    MollieProfile,
    MollieProfileMode,
    MollieProfileStatus,
    MollieStatus,
    Permissions,
} from '@stamhoofd/structures';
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

    describe('When Mollie does not answer', () => {
        async function setup() {
            const organization = await new OrganizationFactory({}).create();
            organization.privateMeta.mollieOnboarding = MollieOnboarding.create({
                canReceivePayments: true,
                canReceiveSettlements: true,
                status: MollieStatus.Completed,
            });
            organization.privateMeta.mollieProfile = MollieProfile.create({
                id: 'pfl_chosen',
                mode: MollieProfileMode.Live,
                name: 'Demovereniging',
                website: 'https://demovereniging.be',
                status: MollieProfileStatus.Verified,
            });
            await organization.save();
            const mollieToken = await mollieMocker.setupToken(organization);
            MollieService.clearCache(organization.id);

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);
            const request = Request.buildJson('POST', '/mollie/check', organization.getApiHost());
            request.headers.authorization = 'Bearer ' + token.accessToken;
            return { organization, mollieToken, request };
        }

        test.each(['onboarding', 'profiles'])(
            'Keeps the status and the profile when the %s are unavailable',
            async (resource) => {
                const { organization, request } = await setup();
                mollieMocker.unavailableResources.add(resource);

                await expect(testServer.test(endpoint, request)).rejects.toMatchObject({
                    code: 'mollie_unavailable',
                });
                const { privateMeta } = (await Organization.getByID(organization.id))!;
                expect(privateMeta.mollieOnboarding?.canReceivePayments).toBe(true);
                expect(privateMeta.mollieProfile?.id).toBe('pfl_chosen');
            },
        );

        test.each([
            ['is expired', new Date(0)],
            ['is not expired yet', new Date(Date.now() + 60 * 60 * 1000)],
        ])('Disconnects when the access was revoked and the token %s', async (_, expiresOn) => {
            const { organization, mollieToken, request } = await setup();
            mollieToken.expiresOn = expiresOn;
            await mollieToken.save();
            mollieMocker.isAccessRevoked = true;

            await testServer.test(endpoint, request);

            const { privateMeta } = (await Organization.getByID(organization.id))!;
            expect(privateMeta.mollieOnboarding).toBeNull();
            expect(privateMeta.mollieProfile).toBeNull();
            expect(await MollieToken.where({ organizationId: organization.id })).toHaveLength(0);
        });
    });
});
