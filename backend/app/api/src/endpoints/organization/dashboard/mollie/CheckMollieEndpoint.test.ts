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
    PayconiqAccount,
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

        test.each([
            ['the status is unavailable', ['onboarding'], false],
            ['the status and the token are unavailable', ['onboarding', 'oauth2'], false],
            ['an expired token can not be refreshed', ['oauth2'], true],
        ])('Stays connected when %s', async (_, resources, isExpired) => {
            const { organization, mollieToken, request } = await setup();
            if (isExpired) {
                mollieToken.expiresOn = new Date(0);
                await mollieToken.save();
            }
            mollieMocker.unavailableResources = new Set(resources);

            await expect(testServer.test(endpoint, request)).rejects.toMatchObject({
                code: 'mollie_unavailable',
            });
            const { privateMeta } = (await Organization.getByID(organization.id))!;
            expect(privateMeta.mollieOnboarding?.canReceivePayments).toBe(true);
            expect(privateMeta.mollieProfile?.id).toBe('pfl_chosen');
            expect(await MollieToken.where({ organizationId: organization.id })).toHaveLength(1);
        });

        test('Updates the status and keeps the profile when only the profiles are unavailable', async () => {
            const { organization, request } = await setup();
            mollieMocker.unavailableResources.add('profiles');
            mollieMocker.onboarding = { status: 'in-review' };

            await testServer.test(endpoint, request);

            const { privateMeta } = (await Organization.getByID(organization.id))!;
            expect(privateMeta.mollieOnboarding?.status).toBe(MollieStatus.InReview);
            expect(privateMeta.mollieProfile?.id).toBe('pfl_chosen');
        });

        test('Keeps what was saved while Mollie was answering', async () => {
            const { organization, request } = await setup();
            mollieMocker.beforeAnswer = async () => {
                const updated = (await Organization.getByID(organization.id))!;
                updated.privateMeta.payconiqAccounts = [PayconiqAccount.create({ apiKey: 'key' })];
                await updated.save();
            };

            await testServer.test(endpoint, request);

            const { privateMeta } = (await Organization.getByID(organization.id))!;
            expect(privateMeta.payconiqAccounts).toHaveLength(1);
        });

        test('Stays disconnected when Mollie was disconnected while it was answering', async () => {
            const { organization, mollieToken, request } = await setup();
            mollieMocker.beforeAnswer = async () => {
                await mollieToken.delete();
                const updated = (await Organization.getByID(organization.id))!;
                updated.privateMeta.mollieOnboarding = null;
                await updated.save();
            };

            await testServer.test(endpoint, request);

            const { privateMeta } = (await Organization.getByID(organization.id))!;
            expect(privateMeta.mollieOnboarding).toBeNull();
        });

        test('Disconnects when two checks at the same time find out that the access was revoked', async () => {
            const { organization, request } = await setup();
            mollieMocker.isAccessRevoked = true;

            await Promise.all([
                testServer.test(endpoint, request),
                testServer.test(endpoint, request),
            ]);

            const { privateMeta } = (await Organization.getByID(organization.id))!;
            expect(privateMeta.mollieOnboarding).toBeNull();
            expect(await MollieToken.where({ organizationId: organization.id })).toHaveLength(0);
        });

        test('Stays connected when Mollie was connected again while the old access was refused', async () => {
            const { organization, request } = await setup();
            mollieMocker.isAccessRevoked = true;
            mollieMocker.beforeAnswer = async () => {
                await mollieMocker.setupToken(organization);
            };

            await expect(testServer.test(endpoint, request)).rejects.toMatchObject({
                code: 'mollie_unavailable',
            });
            const { privateMeta } = (await Organization.getByID(organization.id))!;
            expect(privateMeta.mollieOnboarding?.canReceivePayments).toBe(true);
            expect(await MollieToken.where({ organizationId: organization.id })).toHaveLength(1);
        });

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
