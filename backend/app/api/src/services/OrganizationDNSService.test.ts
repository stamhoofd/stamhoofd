import { SESv2Client } from '@aws-sdk/client-sesv2';
import { EmailMocker } from '@stamhoofd/email';
import {
    EmailTemplateFactory,
    Organization,
    OrganizationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DNSRecord, DNSRecordType, EmailTemplateType, Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Formatter } from '@stamhoofd/utility';
import { OrganizationDNSService } from './OrganizationDNSService.js';

const validateDNSRecordsMock = vi.hoisted(() => vi.fn());

vi.mock('@stamhoofd/models/helpers/DNSValidator.js', () => ({
    validateDNSRecords: validateDNSRecordsMock,
}));

const templateTypes = [
    EmailTemplateType.OrganizationStableDNS,
    EmailTemplateType.OrganizationUnstableDNS,
    EmailTemplateType.OrganizationValidDNS,
    EmailTemplateType.OrganizationInvalidDNS,
    EmailTemplateType.OrganizationDNSSetupComplete,
];

async function createTemplates() {
    for (const type of templateTypes) {
        await new EmailTemplateFactory({
            type,
            subject: type,
            html: '<p>{{organizationName}} - {{mailDomain}}</p>',
            text: '{{organizationName}} - {{mailDomain}}',
        }).create();
    }
}

async function createOrganizationWithAdmin(): Promise<Organization> {
    const organization = await new OrganizationFactory({}).create();
    await new UserFactory({
        organization,
        email: 'admin@example.com',
        firstName: 'Ad',
        lastName: 'Min',
        permissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();
    return organization;
}

function daysAgo(days: number) {
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function setupEnvironment() {
    TestUtils.setEnvironment('userMode', 'organization');

    // The notification emails localize the marketing domain, which the shared test environment does not set
    TestUtils.setEnvironment('domains', {
        ...STAMHOOFD.domains,
        marketing: { '': 'stamhoofd.dev', BE: 'be.stamhoofd.dev', NL: 'nl.stamhoofd.dev' },
    });
}

describe('OrganizationDNSService.updateDNSRecords notifications', () => {
    beforeAll(async () => {
        await createTemplates();
    });

    beforeEach(() => {
        setupEnvironment();
        validateDNSRecordsMock.mockReset();
    });

    test('Sends the setup complete email the first time the mail domain becomes valid', async () => {
        validateDNSRecordsMock.mockResolvedValue({ allValid: true, hasAllNonTXT: true });

        const organization = await createOrganizationWithAdmin();
        organization.privateMeta.pendingMailDomain = 'mail.example.com';
        organization.privateMeta.mailDomainActive = false;
        organization.serverMeta.didSendDomainSetupMail = false;
        await organization.save();

        await OrganizationDNSService.updateDNSRecords(organization);

        const emails = await EmailMocker.transactional.getSucceededEmails();
        expect(emails).toHaveLength(1);
        expect(emails[0].subject).toBe(EmailTemplateType.OrganizationDNSSetupComplete);
        expect(emails[0].to).toContain('admin@example.com');
        expect(emails[0].html).toContain('mail.example.com');
        expect(emails[0].html).toContain(organization.name);
        expect(emails[0].bcc).toBeUndefined();

        expect(organization.privateMeta.mailDomain).toBe('mail.example.com');
        expect(organization.privateMeta.pendingMailDomain).toBe(null);
        expect(organization.privateMeta.mailDomainActive).toBe(true);
        expect(organization.serverMeta.didSendDomainSetupMail).toBe(true);
    });

    test('Sends the valid DNS email instead of the setup complete email once the setup email was sent before', async () => {
        validateDNSRecordsMock.mockResolvedValue({ allValid: true, hasAllNonTXT: true });

        const organization = await createOrganizationWithAdmin();
        organization.privateMeta.pendingMailDomain = 'mail.example.com';
        organization.privateMeta.mailDomainActive = false;
        organization.serverMeta.didSendDomainSetupMail = true;
        organization.serverMeta.DNSRecordWarningCount = 1;
        await organization.save();

        await OrganizationDNSService.updateDNSRecords(organization);

        const emails = await EmailMocker.transactional.getSucceededEmails();
        expect(emails).toHaveLength(1);
        expect(emails[0].subject).toBe(EmailTemplateType.OrganizationValidDNS);
        expect(emails[0].bcc).toBeUndefined();
        expect(organization.serverMeta.DNSRecordWarningCount).toBe(0);
    });

    test('Sends the stable DNS email with a bcc when the DNS settings become stable again', async () => {
        validateDNSRecordsMock.mockResolvedValue({ allValid: true, hasAllNonTXT: true });

        const organization = await createOrganizationWithAdmin();
        organization.serverMeta.isDNSUnstable = true;
        organization.serverMeta.lastInvalidDNSDates = [];
        await organization.save();

        await OrganizationDNSService.updateDNSRecords(organization);

        const emails = await EmailMocker.transactional.getSucceededEmails();
        expect(emails).toHaveLength(1);
        expect(emails[0].subject).toBe(EmailTemplateType.OrganizationStableDNS);
        expect(emails[0].bcc).toContain('simon@stamhoofd.be');
        expect(organization.serverMeta.isDNSUnstable).toBe(false);
    });

    test('Sends the unstable DNS email with a bcc when the DNS settings become unstable', async () => {
        validateDNSRecordsMock.mockResolvedValue({ allValid: false, hasAllNonTXT: false });

        const organization = await createOrganizationWithAdmin();
        organization.privateMeta.mailDomain = 'mail.example.com';
        organization.privateMeta.mailDomainActive = true;
        organization.serverMeta.isDNSUnstable = false;
        organization.serverMeta.firstInvalidDNSRecords = undefined;

        // 4 earlier failures + the one of this run makes the DNS unstable
        organization.serverMeta.lastInvalidDNSDates = [
            daysAgo(1),
            daysAgo(2),
            daysAgo(3),
            daysAgo(4),
        ];
        await organization.save();

        await OrganizationDNSService.updateDNSRecords(organization);

        const emails = await EmailMocker.transactional.getSucceededEmails();
        expect(emails).toHaveLength(1);
        expect(emails[0].subject).toBe(EmailTemplateType.OrganizationUnstableDNS);
        expect(emails[0].bcc).toContain('simon@stamhoofd.be');

        expect(organization.serverMeta.isDNSUnstable).toBe(true);
        expect(organization.privateMeta.mailDomain).toBe(null);
        expect(organization.privateMeta.pendingMailDomain).toBe('mail.example.com');
        expect(organization.privateMeta.mailDomainActive).toBe(false);
    });

    test('Sends the invalid DNS email once when the DNS settings break without becoming unstable', async () => {
        validateDNSRecordsMock.mockResolvedValue({ allValid: false, hasAllNonTXT: false });

        const organization = await createOrganizationWithAdmin();
        organization.privateMeta.mailDomain = 'mail.example.com';
        organization.privateMeta.mailDomainActive = true;
        organization.serverMeta.didSendDomainSetupMail = true;
        organization.serverMeta.DNSRecordWarningCount = 0;
        await organization.save();

        await OrganizationDNSService.updateDNSRecords(organization);

        const emails = await EmailMocker.transactional.getSucceededEmails();
        expect(emails).toHaveLength(1);
        expect(emails[0].subject).toBe(EmailTemplateType.OrganizationInvalidDNS);
        expect(emails[0].bcc).toBeUndefined();
        expect(organization.serverMeta.DNSRecordWarningCount).toBe(1);

        await OrganizationDNSService.updateDNSRecords(organization);
        expect(await EmailMocker.transactional.getSucceededEmails()).toHaveLength(1);
    });
});

describe('OrganizationDNSService.updateDNSRecords register domain', () => {
    beforeAll(async () => {
        await createTemplates();
    });

    beforeEach(() => {
        setupEnvironment();
        validateDNSRecordsMock.mockReset();
    });

    test('Activates the pending register domain when no other organization uses it', async () => {
        validateDNSRecordsMock.mockResolvedValue({ allValid: true, hasAllNonTXT: true });

        const organization = await createOrganizationWithAdmin();
        organization.privateMeta.pendingRegisterDomain = 'inschrijven.free-domain.be';
        await organization.save();

        await OrganizationDNSService.updateDNSRecords(organization);

        const saved = await Organization.getByID(organization.id);
        expect(saved?.registerDomain).toBe('inschrijven.free-domain.be');
        expect(saved?.privateMeta.pendingRegisterDomain).toBe(null);
    });

    test('Clears the pending register domain and saves invalid DNS settings when another organization uses it', async () => {
        validateDNSRecordsMock.mockResolvedValue({ allValid: false, hasAllNonTXT: true });

        const owner = await new OrganizationFactory({
            domain: 'inschrijven.used-invalid.be',
        }).create();
        const organization = await createOrganizationWithAdmin();
        organization.privateMeta.pendingRegisterDomain = 'inschrijven.used-invalid.be';
        organization.privateMeta.mailDomain = 'used-invalid.be';
        organization.privateMeta.mailDomainActive = true;
        await organization.save();

        await OrganizationDNSService.updateDNSRecords(organization);

        const saved = await Organization.getByID(organization.id);
        expect(saved?.registerDomain).toBe(null);
        expect(saved?.privateMeta.pendingRegisterDomain).toBe(null);
        expect(saved?.privateMeta.mailDomain).toBe(null);
        expect(saved?.privateMeta.pendingMailDomain).toBe('used-invalid.be');
        expect(saved?.privateMeta.mailDomainActive).toBe(false);

        const savedOwner = await Organization.getByID(owner.id);
        expect(savedOwner?.registerDomain).toBe('inschrijven.used-invalid.be');
    });

    test('Activates only the mail domain when another organization uses the register domain', async () => {
        validateDNSRecordsMock.mockResolvedValue({ allValid: true, hasAllNonTXT: true });

        await new OrganizationFactory({ domain: 'inschrijven.used-valid.be' }).create();
        const organization = await createOrganizationWithAdmin();
        organization.privateMeta.pendingRegisterDomain = 'inschrijven.used-valid.be';
        organization.privateMeta.pendingMailDomain = 'used-valid.be';
        organization.privateMeta.mailFromDomain = 'stamhoofd.used-valid.be';
        organization.privateMeta.dnsRecords = [
            'stamhoofd.used-valid.be.',
            'inschrijven.used-valid.be.',
        ].map((name) =>
            DNSRecord.create({ type: DNSRecordType.CNAME, name, value: 'cname.stamhoofd.dev.' }),
        );
        await organization.save();

        await OrganizationDNSService.updateDNSRecords(organization);

        const saved = await Organization.getByID(organization.id);
        expect(saved?.registerDomain).toBe(null);
        expect(saved?.privateMeta.pendingRegisterDomain).toBe(null);
        expect(saved?.privateMeta.dnsRecords.map((r) => r.name)).toEqual([
            'stamhoofd.used-valid.be.',
        ]);
        expect(saved?.privateMeta.mailDomain).toBe('used-valid.be');
        expect(saved?.privateMeta.mailDomainActive).toBe(true);
    });
});

describe('OrganizationDNSService with a shared mail domain', () => {
    async function createOrganizations(mailDomain: string) {
        const owner = await new OrganizationFactory({}).create();
        const organization = await new OrganizationFactory({}).create();
        for (const o of [owner, organization]) {
            o.serverMeta.privateDKIMKey = 'private';
            o.serverMeta.publicDKIMKey = 'public';
            o.privateMeta.mailDomain = mailDomain;
            o.privateMeta.mailFromDomain = o === owner ? 'a.' + mailDomain : 'b.' + mailDomain;
            await o.save();
        }
        return { owner, organization };
    }

    function mockSES(mailDomain: string) {
        const commands: string[] = [];
        vi.spyOn(SESv2Client.prototype, 'send').mockImplementation(((command: object) => {
            commands.push(command.constructor.name);
            return Promise.resolve({
                ConfigurationSetName: Formatter.slug(STAMHOOFD.platformName + '-domains'),
                VerifiedForSendingStatus: false,
                MailFromAttributes: { MailFromDomain: 'a.' + mailDomain },
            });
        }) as never);
        return commands;
    }

    beforeEach(() => {
        setupEnvironment();
        TestUtils.setEnvironment('environment', 'production');
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test('Does not delete the AWS identity while another organization uses it', async () => {
        const mailDomain = 'shared-delete.be';
        const { owner, organization } = await createOrganizations(mailDomain);
        const commands = mockSES(mailDomain);

        await OrganizationDNSService.deleteAWSMailIdenitity(organization, mailDomain);
        expect(commands).toEqual([]);

        owner.privateMeta.mailDomain = null;
        await owner.save();
        await OrganizationDNSService.deleteAWSMailIdenitity(organization, mailDomain);
        expect(commands).toEqual(['GetEmailIdentityCommand', 'DeleteEmailIdentityCommand']);
    });

    test('Does not replace the MAIL FROM domain while another organization uses the identity', async () => {
        const mailDomain = 'shared-mail-from.be';
        const { owner, organization } = await createOrganizations(mailDomain);
        const commands = mockSES(mailDomain);

        await OrganizationDNSService.updateAWSMailIdenitity(organization);
        expect(commands).toEqual(['GetEmailIdentityCommand']);

        owner.privateMeta.mailDomain = null;
        await owner.save();
        await OrganizationDNSService.updateAWSMailIdenitity(organization);
        expect(commands).toContain('PutEmailIdentityMailFromAttributesCommand');
    });
});
