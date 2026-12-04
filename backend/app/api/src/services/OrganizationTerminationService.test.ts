import { EmailAddress, EmailMocker } from '@stamhoofd/email';
import {
    EmailTemplate,
    EmailTemplateFactory,
    Member,
    MemberFactory,
    Organization,
    OrganizationFactory,
    Platform,
    STPackageFactory,
    UserFactory,
} from '@stamhoofd/models';
import { EmailTemplateType, Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Formatter } from '@stamhoofd/utility';
import { vi } from 'vitest';
import { OrganizationAnonymizationService } from './OrganizationAnonymizationService.js';
import { OrganizationTerminationService } from './OrganizationTerminationService.js';

const DAY = 24 * 60 * 60 * 1000;
const YEAR = 365 * DAY;

describe('OrganizationTerminationService', () => {
    const now = new Date();

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    afterEach(async () => {
        const platform = await Platform.getForEditing();
        platform.membershipOrganizationId = null;
        await platform.save();
    });

    async function createTemplate() {
        await new EmailTemplateFactory({
            type: EmailTemplateType.OrganizationInactivityNotice,
            html: '<p>{{organizationName}} stops on {{terminationDate}}</p>',
        }).create();
    }

    /**
     * An organization that was created 5 years ago, with one full administrator.
     */
    async function createOrganization(options: { adminLastActiveAt: Date | null }) {
        const organization = await new OrganizationFactory({}).create();
        organization.createdAt = new Date(now.getTime() - 5 * YEAR);
        await organization.save();

        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        admin.createdAt = new Date(now.getTime() - 5 * YEAR);
        admin.lastActiveAt = options.adminLastActiveAt;
        await admin.save();

        return { organization, admin };
    }

    async function reload(organization: Organization) {
        return (await Organization.getByID(organization.id))!;
    }

    describe('sendInactivityNotices', () => {
        test('announces the termination to the administrators of an organization that is inactive for 2 years', async () => {
            await createTemplate();
            const { organization, admin } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });

            // A package that stopped more than 2 years ago doesn't count
            await new STPackageFactory({
                organization,
                removeAt: new Date(now.getTime() - 3 * YEAR),
            }).create();

            await OrganizationTerminationService.sendInactivityNotices(now);

            // Other organizations in the test database can get a notice too
            const emails = (await EmailMocker.getSucceededEmails()).filter((email) =>
                email.to.includes(admin.email),
            );
            expect(emails).toHaveLength(1);
            expect(emails[0].html).toContain(
                organization.name +
                    ' stops on ' +
                    Formatter.date(new Date(now.getTime() + 31 * DAY)),
            );

            const saved = await reload(organization);
            expect(saved.inactivityNoticeAt).not.toBeNull();
            expect(saved.active).toBe(true);
        });

        test('skips an organization with an administrator who signed in during the last 2 years', async () => {
            await createTemplate();
            const { organization } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 1 * YEAR),
            });

            await OrganizationTerminationService.sendInactivityNotices(now);

            expect(await EmailMocker.getSucceededEmails()).toHaveLength(0);
            expect((await reload(organization)).inactivityNoticeAt).toBeNull();
        });

        test('skips an organization with a package that was running during the last 2 years', async () => {
            await createTemplate();
            const { organization } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });
            await new STPackageFactory({
                organization,
                removeAt: new Date(now.getTime() - 1 * YEAR),
            }).create();

            await OrganizationTerminationService.sendInactivityNotices(now);

            expect((await reload(organization)).inactivityNoticeAt).toBeNull();
        });

        test('skips an organization when it is unknown when its administrator was last active', async () => {
            await createTemplate();
            const { organization } = await createOrganization({ adminLastActiveAt: null });

            // Activity is only tracked since August 2026
            const noticeDate = new Date('2027-01-01T00:00:00Z');
            await OrganizationTerminationService.sendInactivityNotices(noticeDate);

            expect((await reload(organization)).inactivityNoticeAt).toBeNull();
        });

        test('never announces the termination of the organization that sells the packages', async () => {
            await createTemplate();
            const { organization } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });
            const platform = await Platform.getForEditing();
            platform.membershipOrganizationId = organization.id;
            await platform.save();

            await OrganizationTerminationService.sendInactivityNotices(now);

            expect((await reload(organization)).inactivityNoticeAt).toBeNull();
        });

        test('continues the termination of an organization without administrators', async () => {
            await createTemplate();
            const { organization, admin } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });
            await admin.delete();

            await OrganizationTerminationService.sendInactivityNotices(now);

            expect((await reload(organization)).inactivityNoticeAt).not.toBeNull();
        });

        test('remembers the attempt to email an administrator whose address is blocked', async () => {
            await createTemplate();
            const { admin } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });
            const address = await EmailAddress.getOrCreate(admin.email, null);
            address.hardBounce = true;
            address.lastAttemptAt = new Date(now.getTime() - 3 * YEAR);
            await address.save();

            await OrganizationTerminationService.sendInactivityNotices(now);

            const emails = await EmailMocker.getSucceededEmails();
            expect(emails.filter((email) => email.to.includes(admin.email))).toHaveLength(0);
            const saved = (await EmailAddress.getByID(address.id))!;
            expect(saved.lastAttemptAt!.getTime()).toBeGreaterThan(now.getTime() - DAY);
        });

        test('does nothing when the email template is missing', async () => {
            await EmailTemplate.delete().where(
                'type',
                EmailTemplateType.OrganizationInactivityNotice,
            );
            const { organization } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });

            await OrganizationTerminationService.sendInactivityNotices(now);

            expect((await reload(organization)).inactivityNoticeAt).toBeNull();
        });
    });

    describe('terminateInactiveOrganizations', () => {
        test('terminates the organization when the notice period has passed', async () => {
            const { organization } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });
            organization.inactivityNoticeAt = new Date(now.getTime() - 32 * DAY);
            await organization.save();

            await OrganizationTerminationService.terminateInactiveOrganizations(now);

            const saved = await reload(organization);
            expect(saved.active).toBe(false);
            expect(saved.anonymizeAfter).not.toBeNull();
            expect(saved.anonymizedAt).toBeNull();
        });

        test('waits until the notice period has passed', async () => {
            const { organization } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });
            organization.inactivityNoticeAt = new Date(now.getTime() - 20 * DAY);
            await organization.save();

            await OrganizationTerminationService.terminateInactiveOrganizations(now);

            const saved = await reload(organization);
            expect(saved.active).toBe(true);
            expect(saved.inactivityNoticeAt).not.toBeNull();
        });

        test('cancels the termination when an administrator signed in after the notice', async () => {
            const { organization } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 5 * DAY),
            });
            organization.inactivityNoticeAt = new Date(now.getTime() - 32 * DAY);
            await organization.save();

            await OrganizationTerminationService.terminateInactiveOrganizations(now);

            const saved = await reload(organization);
            expect(saved.active).toBe(true);
            expect(saved.inactivityNoticeAt).toBeNull();
            expect(saved.anonymizeAfter).toBeNull();
        });
    });

    describe('terminateInactiveOrganizations with a new package', () => {
        test('cancels the termination when a package was activated after the notice', async () => {
            const { organization } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });
            organization.inactivityNoticeAt = new Date(now.getTime() - 32 * DAY);
            await organization.save();
            await new STPackageFactory({ organization }).create();

            await OrganizationTerminationService.terminateInactiveOrganizations(now);

            const saved = await reload(organization);
            expect(saved.active).toBe(true);
            expect(saved.inactivityNoticeAt).toBeNull();
        });
    });

    describe('run', () => {
        test('does nothing on a platform', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            await createTemplate();
            const { organization } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });
            const noticed = (
                await createOrganization({ adminLastActiveAt: new Date(now.getTime() - 3 * YEAR) })
            ).organization;
            noticed.inactivityNoticeAt = new Date(now.getTime() - 32 * DAY);
            await noticed.save();

            await OrganizationTerminationService.run(now);

            expect((await reload(organization)).inactivityNoticeAt).toBeNull();
            expect((await reload(noticed)).active).toBe(true);
        });
    });

    describe('dry run', () => {
        test('sends no notice', async () => {
            await createTemplate();
            const { organization, admin } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });

            await OrganizationTerminationService.run(now, { dryRun: true });

            const emails = (await EmailMocker.getSucceededEmails()).filter((email) =>
                email.to.includes(admin.email),
            );
            expect(emails).toHaveLength(0);
            expect((await reload(organization)).inactivityNoticeAt).toBeNull();
        });

        test('terminates no organization', async () => {
            const { organization } = await createOrganization({
                adminLastActiveAt: new Date(now.getTime() - 3 * YEAR),
            });
            organization.inactivityNoticeAt = new Date(now.getTime() - 32 * DAY);
            await organization.save();

            await OrganizationTerminationService.run(now, { dryRun: true });

            const saved = await reload(organization);
            expect(saved.active).toBe(true);
            expect(saved.anonymizeAfter).toBeNull();
        });

        test('anonymizes no organization', async () => {
            const { organization } = await createOrganization({ adminLastActiveAt: null });
            const member = await new MemberFactory({ organization }).create();
            await OrganizationTerminationService.terminate(
                organization,
                new Date(now.getTime() - 31 * DAY),
            );

            await OrganizationTerminationService.run(now, { dryRun: true });

            expect((await reload(organization)).anonymizedAt).toBeNull();
            expect(await Member.getByID(member.id)).toBeDefined();
        });
    });

    describe('anonymizeTerminatedOrganizations', () => {
        test('anonymizes an organization 30 days after it was terminated', async () => {
            const { organization } = await createOrganization({ adminLastActiveAt: null });
            const member = await new MemberFactory({ organization }).create();
            await OrganizationTerminationService.terminate(
                organization,
                new Date(now.getTime() - 31 * DAY),
            );

            await OrganizationTerminationService.anonymizeTerminatedOrganizations(now);

            expect((await reload(organization)).anonymizedAt).not.toBeNull();
            expect(await Member.getByID(member.id)).toBeUndefined();
        });

        test('keeps the data of an inactive organization without anonymization date', async () => {
            const { organization } = await createOrganization({ adminLastActiveAt: null });
            const member = await new MemberFactory({ organization }).create();
            organization.active = false;
            await organization.save();

            await OrganizationTerminationService.anonymizeTerminatedOrganizations(
                new Date(now.getTime() + 3 * YEAR),
            );

            expect((await reload(organization)).anonymizedAt).toBeNull();
            expect(await Member.getByID(member.id)).toBeDefined();
        });

        test('keeps the data during the first 30 days after the termination', async () => {
            const { organization } = await createOrganization({ adminLastActiveAt: null });
            const member = await new MemberFactory({ organization }).create();
            await OrganizationTerminationService.terminate(
                organization,
                new Date(now.getTime() - 20 * DAY),
            );

            await OrganizationTerminationService.anonymizeTerminatedOrganizations(now);

            expect((await reload(organization)).anonymizedAt).toBeNull();
            expect(await Member.getByID(member.id)).toBeDefined();
        });

        test('keeps an organization that was activated again while another one was anonymized', async () => {
            const first = (await createOrganization({ adminLastActiveAt: null })).organization;
            const second = (await createOrganization({ adminLastActiveAt: null })).organization;
            const terminatedAt = new Date(now.getTime() - 31 * DAY);
            await OrganizationTerminationService.terminate(first, terminatedAt);
            await OrganizationTerminationService.terminate(second, terminatedAt);
            const member = await new MemberFactory({ organization: second }).create();
            const firstMember = await new MemberFactory({ organization: first }).create();

            // Whichever is anonymized first activates the other one
            const anonymize = OrganizationAnonymizationService.anonymize.bind(
                OrganizationAnonymizationService,
            );
            const anonymized: string[] = [];
            vi.spyOn(OrganizationAnonymizationService, 'anonymize').mockImplementation(
                async (organization) => {
                    if (organization.id !== first.id && organization.id !== second.id) {
                        // Left behind by another test
                        return await anonymize(organization);
                    }
                    anonymized.push(organization.id);
                    for (const other of [first, second]) {
                        if (other.id !== organization.id) {
                            const current = await reload(other);
                            current.active = true;
                            current.anonymizeAfter = null;
                            await current.save();
                        }
                    }
                    await anonymize(organization);
                },
            );

            await OrganizationTerminationService.anonymizeTerminatedOrganizations(now);
            vi.restoreAllMocks();

            expect(anonymized).toHaveLength(1);
            const kept = anonymized[0] === first.id ? second : first;
            const keptMember = anonymized[0] === first.id ? member : firstMember;
            expect((await reload(kept)).anonymizedAt).toBeNull();
            expect((await reload(kept)).active).toBe(true);
            expect(await Member.getByID(keptMember.id)).toBeDefined();
        });

        test('never anonymizes the organization that sells the packages', async () => {
            const { organization } = await createOrganization({ adminLastActiveAt: null });
            await OrganizationTerminationService.terminate(
                organization,
                new Date(now.getTime() - 31 * DAY),
            );
            const platform = await Platform.getForEditing();
            platform.membershipOrganizationId = organization.id;
            await platform.save();

            await OrganizationTerminationService.anonymizeTerminatedOrganizations(now);

            expect((await reload(organization)).anonymizedAt).toBeNull();
        });

        test('never anonymizes an inactive organization that was not terminated', async () => {
            const { organization } = await createOrganization({ adminLastActiveAt: null });
            organization.active = false;
            await organization.save();

            await OrganizationTerminationService.anonymizeTerminatedOrganizations(now);

            expect((await reload(organization)).anonymizedAt).toBeNull();
        });
    });
});
