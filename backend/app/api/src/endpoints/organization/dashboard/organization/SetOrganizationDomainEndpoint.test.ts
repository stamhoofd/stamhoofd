import { Request } from '@stamhoofd/node-endpoints';
import { Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { OrganizationDomains, Permissions, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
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
});
