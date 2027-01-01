import { Request } from '@stamhoofd/node-endpoints';
import type { Token } from '@stamhoofd/models';
import { Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import {
    DNSRecord,
    DNSRecordStatus,
    DNSRecordType,
    OrganizationDomains,
    Permissions,
    UserPermissions,
    Version,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { SetOrganizationDomainEndpoint } from './SetOrganizationDomainEndpoint.js';

describe('Endpoint.SetOrganizationDomain', () => {
    const endpoint = new SetOrganizationDomainEndpoint();

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
        TestUtils.setEnvironment('domains', {
            ...STAMHOOFD.domains,
            registration: { '': 'registration.stamhoofd.dev' },
            registrationCname: { '': 'registration-cname.stamhoofd.dev' },
        });
    });

    async function setDomains(
        organization: Organization,
        domains: { registerDomain: string | null; mailDomain: string | null },
    ) {
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);

        const request = Request.buildJson(
            'POST',
            `/v${Version}/organization/domain`,
            organization.getApiHost(),
            OrganizationDomains.create(domains),
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    }

    test('Stores an unused register domain as pending', async () => {
        const organization = await new OrganizationFactory({}).create();

        await setDomains(organization, {
            registerDomain: 'inschrijven.endpoint-free.be',
            mailDomain: 'endpoint-free.be',
        });

        const saved = await Organization.getByID(organization.id);
        expect(saved?.privateMeta.pendingRegisterDomain).toBe('inschrijven.endpoint-free.be');
        expect(saved?.privateMeta.pendingMailDomain).toBe('endpoint-free.be');
    });

    test('Stores only the mail domain when another organization uses the register domain', async () => {
        await new OrganizationFactory({ domain: 'inschrijven.endpoint-used.be' }).create();
        const organization = await new OrganizationFactory({}).create();

        await setDomains(organization, {
            registerDomain: 'Inschrijven.endpoint-used.be',
            mailDomain: 'endpoint-used.be',
        });

        const saved = await Organization.getByID(organization.id);
        expect(saved?.registerDomain).toBe(null);
        expect(saved?.privateMeta.pendingRegisterDomain).toBe(null);
        expect(saved?.privateMeta.pendingMailDomain).toBe('endpoint-used.be');
        expect(saved?.privateMeta.dnsRecords.map((r) => r.name)).not.toContain(
            'inschrijven.endpoint-used.be.',
        );
    });

    test('Saving the same domains again keeps the mail domain active when another organization uses the register domain', async () => {
        await new OrganizationFactory({ domain: 'inschrijven.endpoint-again.be' }).create();
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.mailDomain = 'endpoint-again.be';
        organization.privateMeta.mailDomainActive = true;
        await organization.save();

        await setDomains(organization, {
            registerDomain: 'inschrijven.endpoint-again.be',
            mailDomain: 'endpoint-again.be',
        });

        const saved = await Organization.getByID(organization.id);
        expect(saved?.registerDomain).toBe(null);
        expect(saved?.privateMeta.mailDomain).toBe('endpoint-again.be');
        expect(saved?.privateMeta.mailDomainActive).toBe(true);
    });

    test('An organization can keep its own register domain', async () => {
        const organization = await new OrganizationFactory({
            domain: 'inschrijven.endpoint-own.be',
        }).create();

        await setDomains(organization, {
            registerDomain: 'inschrijven.endpoint-own.be',
            mailDomain: 'endpoint-own.be',
        });

        const saved = await Organization.getByID(organization.id);
        expect(saved?.registerDomain).toBe('inschrijven.endpoint-own.be');
    });

    describe('Sharing a mail domain', () => {
        const mailDomain = 'endpoint-shared.be';

        async function createOwner() {
            const owner = await new OrganizationFactory({
                domain: 'inschrijven.' + mailDomain,
            }).create();
            owner.serverMeta.privateDKIMKey = 'owner-private-key';
            owner.serverMeta.publicDKIMKey = 'owner-public-key';
            owner.privateMeta.mailDomain = mailDomain;
            owner.privateMeta.mailDomainActive = true;
            owner.privateMeta.mailFromDomain = 'inschrijven.' + mailDomain;
            owner.privateMeta.dnsRecords = [
                DNSRecord.create({
                    type: DNSRecordType.CNAME,
                    name: 'inschrijven.' + mailDomain + '.',
                    value: 'registration-cname.stamhoofd.dev.',
                    status: DNSRecordStatus.Valid,
                }),
                DNSRecord.create({
                    type: DNSRecordType.TXT,
                    name: 'stamhoofd._domainkey.' + mailDomain + '.',
                    value: 'v=DKIM1; k=rsa; p=owner-public-key',
                    status: DNSRecordStatus.Valid,
                }),
            ];
            await owner.save();
            return owner;
        }

        async function createToken(
            organization: Organization,
            { email, platformAdmin }: { email: string; platformAdmin: boolean },
        ) {
            const user = await new UserFactory({
                organization,
                email,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            if (platformAdmin) {
                user.permissions = UserPermissions.create({
                    globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
                });
                await user.save();
            }
            return await SessionService.createSession(user);
        }

        async function shareMailDomain(
            organization: Organization,
            token: Token,
            registerDomain: string | null = null,
        ) {
            const request = Request.buildJson(
                'POST',
                `/v${Version}/organization/domain`,
                organization.getApiHost(),
                OrganizationDomains.create({ mailDomain, registerDomain, shareMailDomain: true }),
            );
            request.headers.authorization = 'Bearer ' + token.accessToken;
            return await testServer.test(endpoint, request);
        }

        afterEach(async () => {
            const owner = await Organization.getByRegisterDomain('inschrijven.' + mailDomain);
            await owner?.delete();
        });

        test('Stamhoofd staff can use the key and DNS records of the other organization', async () => {
            const owner = await createOwner();
            const organization = await new OrganizationFactory({}).create();
            const token = await createToken(organization, {
                email: 'share-staff@stamhoofd.be',
                platformAdmin: true,
            });

            const response = await shareMailDomain(organization, token);
            expect(JSON.stringify(response.body)).not.toContain('owner-private-key');

            const saved = await Organization.getByID(organization.id);
            expect(saved?.serverMeta.privateDKIMKey).toBe('owner-private-key');
            expect(saved?.serverMeta.publicDKIMKey).toBe('owner-public-key');
            expect(saved?.serverMeta.sharedDKIMKeyDomain).toBe(mailDomain);
            expect(saved?.registerDomain).toBe(null);
            expect(saved?.privateMeta.pendingRegisterDomain).toBe(null);
            expect(saved?.privateMeta.mailFromDomain).toBe(owner.privateMeta.mailFromDomain);

            // Still has to be validated before it is used
            expect(saved?.privateMeta.mailDomain).toBe(null);
            expect(saved?.privateMeta.pendingMailDomain).toBe(mailDomain);
            expect(saved?.privateMeta.mailDomainActive).toBe(false);
            expect(
                saved?.privateMeta.dnsRecords.map((r) => [r.type, r.name, r.value, r.status]),
            ).toEqual(
                owner.privateMeta.dnsRecords.map((r) => [
                    r.type,
                    r.name,
                    r.value,
                    DNSRecordStatus.Pending,
                ]),
            );
        });

        test.each([
            { email: 'share-admin@example.com', platformAdmin: false },
            { email: 'share-no-platform@stamhoofd.be', platformAdmin: false },
            { email: 'share-platform@example.com', platformAdmin: true },
        ])('Refuses $email with platformAdmin=$platformAdmin', async ({ email, platformAdmin }) => {
            await createOwner();
            const organization = await new OrganizationFactory({}).create();
            const token = await createToken(organization, { email, platformAdmin });

            await expect(shareMailDomain(organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );

            const saved = await Organization.getByID(organization.id);
            expect(saved?.serverMeta.privateDKIMKey).toBeUndefined();
            expect(saved?.privateMeta.pendingMailDomain).toBe(null);
        });

        test('An organization gets its own key when it sets the same mail domain without sharing', async () => {
            await createOwner();
            const organization = await new OrganizationFactory({}).create();

            await setDomains(organization, { registerDomain: null, mailDomain });

            const saved = await Organization.getByID(organization.id);
            expect(saved?.serverMeta.privateDKIMKey).toBeDefined();
            expect(saved?.serverMeta.privateDKIMKey).not.toBe('owner-private-key');
            expect(saved?.privateMeta.mailDomain).toBe(null);
        });

        test('Refuses an impersonated staff account', async () => {
            await createOwner();
            const organization = await new OrganizationFactory({}).create();
            const staff = await new UserFactory({
                email: 'share-impersonated@stamhoofd.be',
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const platformAdmin = await new UserFactory({
                email: 'share-impersonator@example.com',
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createImpersonationSession(platformAdmin, staff);

            await expect(shareMailDomain(organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'not_allowed_while_impersonating' }),
            );
        });

        test.each(['owner', 'other organization'])(
            'When the %s moves to another domain, its DKIM record does not prove control for the other one',
            async (moving) => {
                const owner = await createOwner();
                const organization = await new OrganizationFactory({}).create();
                const token = await createToken(organization, {
                    email: `share-move-${moving === 'owner' ? 1 : 2}@stamhoofd.be`,
                    platformAdmin: true,
                });
                await shareMailDomain(organization, token);
                const [first, second] =
                    moving === 'owner' ? [owner, organization] : [organization, owner];

                await setDomains(first, { registerDomain: null, mailDomain: 'endpoint-moved.be' });
                await setDomains(second, { registerDomain: null, mailDomain: 'endpoint-moved.be' });

                const savedFirst = (await Organization.getByID(first.id))!;
                const savedSecond = (await Organization.getByID(second.id))!;
                expect(savedSecond.serverMeta.publicDKIMKey).not.toBe(
                    savedFirst.serverMeta.publicDKIMKey,
                );
            },
        );

        test('An organization can not claim an older domain of the owner with the shared key', async () => {
            const owner = await createOwner();
            const organization = await new OrganizationFactory({}).create();
            const token = await createToken(organization, {
                email: 'share-old-domain@stamhoofd.be',
                platformAdmin: true,
            });
            await shareMailDomain(organization, token);

            // Nobody else has the key anymore, but it can still be in the DNS records of an older domain
            await setDomains(owner, { registerDomain: null, mailDomain: null });
            await setDomains(organization, {
                registerDomain: null,
                mailDomain: 'endpoint-old-domain.be',
            });

            const saved = await Organization.getByID(organization.id);
            expect(saved?.serverMeta.privateDKIMKey).toBeDefined();
            expect(saved?.serverMeta.publicDKIMKey).not.toBe('owner-public-key');
            expect(saved?.serverMeta.sharedDKIMKeyDomain).toBe(null);
        });

        test('A shared key that came back with an outdated save is not used for another domain', async () => {
            await createOwner();
            const organization = await new OrganizationFactory({}).create();
            const token = await createToken(organization, {
                email: 'share-outdated-save@stamhoofd.be',
                platformAdmin: true,
            });
            await shareMailDomain(organization, token);

            const outdated = (await Organization.getByID(organization.id))!;
            await setDomains(organization, {
                registerDomain: null,
                mailDomain: 'endpoint-outdated.be',
            });
            outdated.serverMeta.DNSRecordWarningCount += 1;
            await outdated.save();
            await setDomains(organization, {
                registerDomain: 'inschrijven.endpoint-outdated.be',
                mailDomain: 'endpoint-outdated.be',
            });

            const saved = await Organization.getByID(organization.id);
            expect(saved?.privateMeta.pendingMailDomain).toBe('endpoint-outdated.be');
            expect(saved?.serverMeta.publicDKIMKey).not.toBe('owner-public-key');
        });

        test('An organization that left a shared domain can not return without staff', async () => {
            await createOwner();
            const organization = await new OrganizationFactory({}).create();
            const token = await createToken(organization, {
                email: 'share-return@stamhoofd.be',
                platformAdmin: true,
            });
            await shareMailDomain(organization, token);

            await setDomains(organization, {
                registerDomain: null,
                mailDomain: 'endpoint-left.be',
            });
            await setDomains(organization, { registerDomain: null, mailDomain });

            const saved = await Organization.getByID(organization.id);
            expect(saved?.serverMeta.publicDKIMKey).not.toBe('owner-public-key');
        });

        test('Leaves out the record of the registration portal of the other organization', async () => {
            const owner = await createOwner();
            owner.privateMeta.mailFromDomain = 'stamhoofd.' + mailDomain;
            await owner.save();
            const organization = await new OrganizationFactory({}).create();
            const token = await createToken(organization, {
                email: 'share-records@stamhoofd.be',
                platformAdmin: true,
            });

            await shareMailDomain(organization, token, 'inschrijven.endpoint-second.be');

            const saved = await Organization.getByID(organization.id);
            expect(saved?.privateMeta.pendingRegisterDomain).toBe('inschrijven.endpoint-second.be');
            expect(saved?.privateMeta.dnsRecords.map((r) => r.name)).toEqual([
                'stamhoofd._domainkey.' + mailDomain + '.',
                'inschrijven.endpoint-second.be.',
            ]);
        });

        test('Fails when no other organization has validated the mail domain', async () => {
            const owner = await createOwner();
            owner.privateMeta.mailDomain = null;
            owner.privateMeta.pendingMailDomain = mailDomain;
            await owner.save();

            const organization = await new OrganizationFactory({}).create();
            const token = await createToken(organization, {
                email: 'share-staff-pending@stamhoofd.be',
                platformAdmin: true,
            });

            await expect(shareMailDomain(organization, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'mail_domain_not_used' }),
            );
        });
    });
});
