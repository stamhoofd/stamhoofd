import { EmailMocker } from '@stamhoofd/email';
import type { Member, Organization } from '@stamhoofd/models';
import {
    Email,
    EmailRecipient,
    EmailTemplateFactory,
    JudicialRecord,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    Platform,
    PlatformResponsibilityFactory,
} from '@stamhoofd/models';
import {
    BooleanStatus,
    EmailTemplateType,
    JudicialRecordFile,
    JudicialRecordReviewDecision,
    judicialRecordFeatureFlag,
    MemberDetails,
    MemberResponsibility,
    Parent,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import '../email-recipient-loaders/judicial-record-members.js';
import { EncryptionKeyTestHelper } from '../../tests/helpers/EncryptionKeyTestHelper.js';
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

        for (const type of [
            EmailTemplateType.JudicialRecordRequired,
            EmailTemplateType.JudicialRecordReminder,
        ]) {
            await new EmailTemplateFactory({ type }).create();
        }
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

    async function createOrganization({ enabled = true, withKey = true } = {}) {
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.featureFlags = enabled ? [judicialRecordFeatureFlag] : [];
        await organization.save();

        if (withKey) {
            await EncryptionKeyTestHelper.createUnlockableKey(organization);
        }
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
            subject: email.subject,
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

        test('members are not emailed before there is a security key to encrypt their extract for', async () => {
            await createMember(await createOrganization({ withKey: false }));

            await sendJudicialRecordEmails();

            expect(await getSentEmails()).toHaveLength(0);
        });

        test('a function the organization defines itself also asks for an extract', async () => {
            const platform = await Platform.getForEditing();
            platform.config.responsibilities = [];
            await platform.save();

            const organization = await createOrganization();
            const ownResponsibility = MemberResponsibility.create({
                name: 'Own function',
                judicialRecordMinimumAge: 16,
            });
            organization.privateMeta.responsibilities = [ownResponsibility];
            await organization.save();
            onTestFinished(async () => {
                // Its member would also be emailed in the next tests
                organization.privateMeta.responsibilities = [];
                await organization.save();
            });

            const member = await createMember(organization, {}, { required: false });
            await new MemberResponsibilityRecordFactory({
                member,
                responsibility: ownResponsibility,
                organizationId: organization.id,
            }).create();

            await sendJudicialRecordEmails();

            expect((await getSentEmails()).map((email) => email.subject)).toEqual([
                EmailTemplateType.JudicialRecordRequired,
            ]);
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

        test('two members who share an address and get the same email are not emailed again', async () => {
            const organization = await createOrganization();
            await new EmailTemplateFactory({
                type: EmailTemplateType.JudicialRecordRequired,
                organization,
                html: '<p>Upload an extract in the member portal</p>',
            }).create();
            const members = [
                await createMember(organization, { firstName: 'Nora' }),
                await createMember(organization, { firstName: 'Lena' }),
            ];

            await sendJudicialRecordEmails();
            await sendJudicialRecordEmails();

            expect(await getSentEmails()).toHaveLength(1);
            const recipients = await EmailRecipient.select()
                .where(
                    'memberId',
                    members.map((member) => member.id),
                )
                .fetch();
            expect(recipients).toHaveLength(2);
            expect(recipients.filter((r) => r.duplicateOfRecipientId !== null)).toHaveLength(1);

            // The one email they share was never attempted: both are asked again
            for (const recipient of recipients) {
                recipient.sentAt = null;
                await recipient.save();
            }
            await sendJudicialRecordEmails();
            expect(await getSentEmails()).toHaveLength(2);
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

        describe('reminders', () => {
            /** Pretends the emails of this member were sent at `date`. */
            async function setEmailedAt(member: Member, date: Date) {
                await EmailRecipient.update()
                    .set('createdAt', date)
                    .where('memberId', member.id)
                    .update();
            }

            const firstRun = new Date('2026-01-15T09:05:00Z');

            test.each([
                { date: '2026-02-14T09:00:00Z', expected: [] },
                {
                    date: '2026-02-15T09:00:00Z',
                    expected: [EmailTemplateType.JudicialRecordReminder],
                },
                {
                    date: '2026-07-14T09:00:00Z',
                    expected: [EmailTemplateType.JudicialRecordReminder],
                },
                {
                    date: '2026-07-15T09:00:00Z',
                    expected: [EmailTemplateType.JudicialRecordRequired],
                },
                // E.g. the approval expired
                {
                    date: '2029-01-15T09:00:00Z',
                    expected: [EmailTemplateType.JudicialRecordRequired],
                },
            ])('emailed on 2026-01-15, run on $date sends $expected', async (scenario) => {
                const member = await createMember(await createOrganization());
                await sendJudicialRecordEmails(firstRun);
                await setEmailedAt(member, firstRun);

                await sendJudicialRecordEmails(new Date(scenario.date));

                const [first, ...next] = await getSentEmails();
                expect(first.subject).toBe(EmailTemplateType.JudicialRecordRequired);
                expect(next.map((email) => email.subject)).toEqual(scenario.expected);
                for (const email of next) {
                    expect(email.html).toContain(`/start/strafregister/${member.id}`);
                }
            });

            test('a member with a rejected extract is reminded a month after the rejection', async () => {
                const member = await createMember(await createOrganization());

                const record = new JudicialRecord();
                record.memberId = member.id;
                record.identityHash = member.identityHash!;
                record.reviewDecision = JudicialRecordReviewDecision.TemporarilyRejected;
                record.reviewedAt = firstRun;
                await record.save();

                await sendJudicialRecordEmails(new Date('2026-02-14T09:00:00Z'));
                expect(await getSentEmails()).toHaveLength(0);

                const secondRun = new Date('2026-02-15T09:00:00Z');
                await sendJudicialRecordEmails(secondRun);
                await setEmailedAt(member, secondRun);
                await sendJudicialRecordEmails(new Date('2026-02-16T09:00:00Z'));
                expect((await getSentEmails()).map((email) => email.subject)).toEqual([
                    EmailTemplateType.JudicialRecordReminder,
                ]);

                await sendJudicialRecordEmails(new Date('2026-03-15T09:00:00Z'));
                expect(await getSentEmails()).toHaveLength(2);
            });

            test('no reminder is sent once the extract is uploaded', async () => {
                const member = await createMember(await createOrganization());
                await sendJudicialRecordEmails(firstRun);
                await setEmailedAt(member, firstRun);

                const record = new JudicialRecord();
                record.memberId = member.id;
                record.identityHash = member.identityHash!;
                record.reviewDecision = JudicialRecordReviewDecision.UnderReview;
                record.file = JudicialRecordFile.create({ reference: 'extract.pdf' });
                await record.save();

                await sendJudicialRecordEmails(new Date('2026-02-20T09:00:00Z'));

                expect(await getSentEmails()).toHaveLength(1);
            });
        });
    });

    describe('platform mode', () => {
        beforeEach(async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            await EncryptionKeyTestHelper.createUnlockableKey(null);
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

        test('an organization cannot turn the feature on for its own members', async () => {
            await createMember(await createOrganization());

            await sendJudicialRecordEmails();

            expect(await getSentEmails()).toHaveLength(0);
        });
    });
});
