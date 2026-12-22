import { EmailMocker } from '@stamhoofd/email';
import type { Organization } from '@stamhoofd/models';
import {
    Email,
    EmailRecipient,
    EmailTemplateFactory,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    Platform,
    PlatformResponsibilityFactory,
} from '@stamhoofd/models';
import type { MemberResponsibility } from '@stamhoofd/structures';
import {
    BooleanStatus,
    EmailTemplateType,
    judicialRecordFeatureFlag,
    MemberDetails,
    Parent,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import '../email-recipient-loaders/judicial-record-members.js';
import { sendJudicialRecordEmails } from './judicial-record-emails.js';

describe('cron.judicial-record-emails', () => {
    let responsibility: MemberResponsibility;

    beforeEach(async () => {
        await setPlatformFlag(false);

        const platform = await Platform.getForEditing();
        platform.config.responsibilities = [];
        await platform.save();

        responsibility = await new PlatformResponsibilityFactory({
            judicialRecordMinimumAge: 16,
        }).create();

        await new EmailTemplateFactory({ type: EmailTemplateType.JudicialRecordRequired }).create();
    });

    afterAll(async () => {
        const platform = await Platform.getForEditing();
        platform.config.responsibilities = [];
        platform.config.featureFlags = [];
        await platform.save();
    });

    async function setPlatformFlag(enabled: boolean) {
        const platform = await Platform.getForEditing();
        platform.config.featureFlags = enabled ? [judicialRecordFeatureFlag] : [];
        await platform.save();
    }

    async function createOrganization({ enabled = true } = {}) {
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.featureFlags = enabled ? [judicialRecordFeatureFlag] : [];
        await organization.save();
        return organization;
    }

    async function createMember(
        organization: Organization,
        details: Partial<MemberDetails> = {},
        { required = true } = {},
    ) {
        const member = await new MemberFactory({
            organization: STAMHOOFD.userMode === 'organization' ? organization : undefined,
            details: MemberDetails.create({
                firstName: 'Nora',
                lastName: 'Peeters',
                birthDay: new Date(1990, 0, 1),
                email: 'nora@example.com',
                ...details,
            }),
        }).create();

        if (required) {
            await new MemberResponsibilityRecordFactory({
                member,
                responsibility,
                organizationId: organization.id,
            }).create();
        }
        return member;
    }

    async function getSentEmails() {
        return (await EmailMocker.transactional.getSucceededEmails()).map((email) => ({
            to: email.to,
            html: email.html,
        }));
    }

    describe('organization mode', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'organization');
        });

        test('a member that needs an extract gets one email with a link to the upload flow', async () => {
            const organization = await createOrganization();
            const member = await createMember(organization);
            await createMember(organization, { email: 'other@example.com' }, { required: false });

            await sendJudicialRecordEmails();
            await sendJudicialRecordEmails();

            const emails = await getSentEmails();
            expect(emails).toHaveLength(1);
            expect(emails[0].to).toContain('nora@example.com');
            expect(emails[0].html).toContain(`/strafregister/${member.id}`);

            const recipients = await EmailRecipient.select().where('memberId', member.id).fetch();
            expect(recipients).toHaveLength(1);
            expect((await Email.getByID(recipients[0].emailId))!.organizationId).toBe(
                organization.id,
            );
        });

        test('an organization uses its own template', async () => {
            const organization = await createOrganization();
            await createMember(organization);
            await new EmailTemplateFactory({
                type: EmailTemplateType.JudicialRecordRequired,
                organization,
                html: '<p>Own template</p>',
            }).create();

            await sendJudicialRecordEmails();

            expect((await getSentEmails()).map((e) => e.html)).toEqual([
                expect.stringContaining('Own template'),
            ]);
        });

        test('members of an organization without the feature are not emailed', async () => {
            await createMember(await createOrganization({ enabled: false }));

            await sendJudicialRecordEmails();

            expect(await getSentEmails()).toHaveLength(0);
        });

        test('an address with capitals is recognised as the address of the member', async () => {
            const member = await createMember(await createOrganization(), {
                email: 'Nora@Example.com',
            });

            await sendJudicialRecordEmails();

            const recipients = await EmailRecipient.select().where('memberId', member.id).fetch();
            expect(recipients).toHaveLength(1);
            expect(recipients[0].email?.toLowerCase()).toBe('nora@example.com');
            expect(recipients[0].firstName).toBe('Nora');
        });

        test.each([
            {
                name: 'the first address of the member and the parents with access',
                details: { alternativeEmails: ['nora.work@example.com'] },
                hasAccess: true,
                expected: ['nora@example.com', 'parent@example.com'],
            },
            {
                name: 'no parents without access',
                details: {},
                hasAccess: false,
                expected: ['nora@example.com'],
            },
        ])('emails $name', async ({ details, hasAccess, expected }) => {
            await createMember(await createOrganization(), {
                ...details,
                parents: [
                    Parent.create({
                        firstName: 'Lies',
                        lastName: 'Peeters',
                        email: 'parent@example.com',
                    }),
                ],
                parentsHaveAccess: BooleanStatus.create({ value: hasAccess }),
            });

            await sendJudicialRecordEmails();

            const emails = await getSentEmails();
            expect(emails).toHaveLength(expected.length);
            for (const address of expected) {
                expect(emails.some((email) => email.to.includes(address))).toBe(true);
            }
        });

        test('a member whose email was never attempted is emailed the next day', async () => {
            const member = await createMember(await createOrganization());
            await sendJudicialRecordEmails();

            const [recipient] = await EmailRecipient.select().where('memberId', member.id).fetch();
            recipient.sentAt = null;
            await recipient.save();

            await sendJudicialRecordEmails();

            expect(await getSentEmails()).toHaveLength(2);
        });
    });

    describe('platform mode', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'platform');
        });

        test('the platform sends one email to a member with responsibilities in multiple organizations', async () => {
            await setPlatformFlag(true);
            const organization = await createOrganization({ enabled: false });
            const member = await createMember(organization);
            await new MemberResponsibilityRecordFactory({
                member,
                responsibility,
                organizationId: (await createOrganization({ enabled: false })).id,
            }).create();

            await sendJudicialRecordEmails();

            expect(await getSentEmails()).toHaveLength(1);
            const recipients = await EmailRecipient.select().where('memberId', member.id).fetch();
            expect((await Email.getByID(recipients[0].emailId))!.organizationId).toBeNull();
        });

        test('only members of the organizations that enabled the feature are emailed', async () => {
            await createMember(await createOrganization());
            await createMember(await createOrganization({ enabled: false }), {
                email: 'other@example.com',
            });

            await sendJudicialRecordEmails();

            const emails = await getSentEmails();
            expect(emails).toHaveLength(1);
            expect(emails[0].to).toContain('nora@example.com');
        });
    });
});
