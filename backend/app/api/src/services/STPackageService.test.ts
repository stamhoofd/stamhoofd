import { logs } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { EmailMocker } from '@stamhoofd/email';
import {
    BalanceItemFactory,
    EmailTemplateFactory,
    Organization,
    OrganizationFactory,
    Platform,
    STPackage,
    UserFactory,
} from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    EmailTemplateType,
    Permissions,
    STPackageMeta,
    STPackageType,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { vi } from 'vitest';
import { BalanceItemService } from './BalanceItemService.js';
import { STPackageService } from './STPackageService.js';

const emit = vi.fn<(record: LogRecord) => void>();

beforeAll(() => {
    logs.setGlobalLoggerProvider({ getLogger: () => ({ emit, enabled: () => true }) });
});

beforeEach(() => {
    emit.mockClear();
});

afterAll(() => {
    logs.disable();
});

const DAY = 1000 * 60 * 60 * 24;

/**
 * A global (not organization scoped) template that only contains the replacements the service fills
 * in, so the rendered email can be asserted without depending on the real template contents.
 */
async function createExpirationTemplate(type: EmailTemplateType) {
    await new EmailTemplateFactory({
        type,
        html:
            '<p>organizationName: {{organizationName}}</p>' +
            '<p>packageName: {{packageName}}</p>' +
            '<p>validUntil: {{validUntil}}</p>' +
            '<p>validUntilDate: {{validUntilDate}}</p>' +
            '<p>renewUrl: {{renewUrl}}</p>',
    }).create();
}

async function createPackage(options: {
    organizationId: string;
    type: STPackageType;
    /**
     * Defaults to 10 days from now: inside the reminder window of every package type.
     */
    validUntil?: Date | null;
    removeAt?: Date | null;
    validAt?: Date | null;
}) {
    const pack = new STPackage();
    pack.organizationId = options.organizationId;
    pack.meta = STPackageMeta.create({
        type: options.type,
        startDate: new Date(Date.now() - 365 * DAY),
    });
    pack.validAt =
        options.validAt !== undefined ? options.validAt : new Date(Date.now() - 365 * DAY);
    pack.validUntil =
        options.validUntil !== undefined ? options.validUntil : new Date(Date.now() + 10 * DAY);
    pack.removeAt = options.removeAt ?? null;
    await pack.save();
    return pack;
}

async function createOrganizationWithAdmin() {
    const organization = await new OrganizationFactory({}).create();
    const admin = await new UserFactory({
        organization,
        firstName: 'Full',
        lastName: 'Admin',
        permissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();
    return { organization, admin };
}

describe('STPackageService', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('sendExpiryEmail', () => {
        test('Sends the reminder to the full admins of the organization and records it on the package', async () => {
            TestUtils.setEnvironment('environment', 'production');
            await createExpirationTemplate(EmailTemplateType.MembersExpirationReminder);

            const { organization, admin } = await createOrganizationWithAdmin();

            // A user without permissions should not receive the reminder
            const member = await new UserFactory({ organization }).create();

            const validUntil = new Date(Date.now() + 10 * DAY);
            const pack = await createPackage({
                organizationId: organization.id,
                type: STPackageType.Members,
                validUntil,
            });

            await STPackageService.sendExpiryEmail(pack);

            const emails = await EmailMocker.getSucceededEmails();
            expect(emails.length).toBe(1);
            expect(emails[0].to).toContain(admin.email);
            expect(emails[0].to).not.toContain(member.email);

            expect(emails[0].html).toContain('organizationName: ' + organization.name);
            expect(emails[0].html).toContain('packageName: ' + pack.meta.name);
            expect(emails[0].html).toContain('validUntil: ' + Formatter.dateTime(validUntil));
            expect(emails[0].html).toContain('validUntilDate: ' + Formatter.date(validUntil));
            expect(emails[0].html).toContain(
                `renewUrl: https://${STAMHOOFD.domains.dashboard ?? 'stamhoofd.app'}/${organization.i18n.locale}/beheerders/${organization.uri}/instellingen/functionaliteiten`,
            );

            expect(pack.lastEmailAt).not.toBeNull();
            expect(pack.emailCount).toBe(1);

            const fromDatabase = await STPackage.getByID(pack.id);
            expect(fromDatabase!.lastEmailAt).not.toBeNull();
            expect(fromDatabase!.emailCount).toBe(1);
        });

        test('Counts the email, but does not set lastEmailAt, for a package type without a reminder', async () => {
            TestUtils.setEnvironment('environment', 'production');
            const { organization } = await createOrganizationWithAdmin();

            // LegacyMembers has no expiration reminder template type
            const pack = await createPackage({
                organizationId: organization.id,
                type: STPackageType.LegacyMembers,
            });

            await STPackageService.sendExpiryEmail(pack);

            expect(await EmailMocker.getSucceededCount()).toBe(0);
            expect(pack.lastEmailAt).toBeNull();
            expect(pack.emailCount).toBe(1);

            const fromDatabase = await STPackage.getByID(pack.id);
            expect(fromDatabase!.lastEmailAt).toBeNull();
            expect(fromDatabase!.emailCount).toBe(1);
        });

        test('Does not send outside production, but still records the email on the package', async () => {
            // The production guard only covers the send itself: the bookkeeping runs in every environment
            expect(STAMHOOFD.environment).not.toBe('production');
            await createExpirationTemplate(EmailTemplateType.MembersExpirationReminder);

            const { organization } = await createOrganizationWithAdmin();
            const pack = await createPackage({
                organizationId: organization.id,
                type: STPackageType.Members,
            });

            await STPackageService.sendExpiryEmail(pack);

            expect(await EmailMocker.getSucceededCount()).toBe(0);
            expect(pack.lastEmailAt).not.toBeNull();
            expect(pack.emailCount).toBe(1);

            const fromDatabase = await STPackage.getByID(pack.id);
            expect(fromDatabase!.lastEmailAt).not.toBeNull();
            expect(fromDatabase!.emailCount).toBe(1);
        });

        test('Logs and skips the email when the organization of the package no longer exists', async () => {
            TestUtils.setEnvironment('environment', 'production');
            await createExpirationTemplate(EmailTemplateType.MembersExpirationReminder);

            const pack = await createPackage({
                organizationId: uuidv4(),
                type: STPackageType.Members,
            });

            await STPackageService.sendExpiryEmail(pack);

            expect(emit).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: 'Could not find package organization',
                }),
            );
            expect(await EmailMocker.getSucceededCount()).toBe(0);

            // A missing organization does not stop the bookkeeping
            expect(pack.emailCount).toBe(1);
        });

        test('Does not send or count a package that is not due', async () => {
            TestUtils.setEnvironment('environment', 'production');
            await createExpirationTemplate(EmailTemplateType.MembersExpirationReminder);

            const { organization } = await createOrganizationWithAdmin();

            const neverActivated = await createPackage({
                organizationId: organization.id,
                type: STPackageType.Members,
                validAt: null,
            });

            // Expires in 100 days, which is outside the 32 day window of a members package
            const notExpiringSoon = await createPackage({
                organizationId: organization.id,
                type: STPackageType.Members,
                validUntil: new Date(Date.now() + 100 * DAY),
            });

            await STPackageService.sendExpiryEmail(neverActivated);
            await STPackageService.sendExpiryEmail(notExpiringSoon);

            expect(await EmailMocker.getSucceededCount()).toBe(0);
            expect(neverActivated.emailCount).toBe(0);
            expect(neverActivated.lastEmailAt).toBeNull();
            expect(notExpiringSoon.emailCount).toBe(0);
            expect(notExpiringSoon.lastEmailAt).toBeNull();
        });

        test('Counts, but does not send, a package that is already removed', async () => {
            TestUtils.setEnvironment('environment', 'production');
            await createExpirationTemplate(EmailTemplateType.MembersExpirationReminder);

            const { organization } = await createOrganizationWithAdmin();
            const pack = await createPackage({
                organizationId: organization.id,
                type: STPackageType.Members,
                removeAt: new Date(Date.now() - DAY),
            });

            await STPackageService.sendExpiryEmail(pack);

            expect(await EmailMocker.getSucceededCount()).toBe(0);
            expect(pack.lastEmailAt).toBeNull();
            expect(pack.emailCount).toBe(1);

            const fromDatabase = await STPackage.getByID(pack.id);
            expect(fromDatabase!.emailCount).toBe(1);
        });
    });

    describe('Failed payments', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'organization');
        });

        /**
         * Last year's package: expired, but not yet removed (removeAt is one month after validUntil),
         * and this year's renewal.
         */
        async function createRenewedPackages(organizationId: string) {
            const lastYear = await createPackage({
                organizationId,
                type: STPackageType.Members,
                validAt: new Date(Date.now() - 400 * DAY),
                validUntil: new Date(Date.now() - 10 * DAY),
                removeAt: new Date(Date.now() + 20 * DAY),
            });
            const thisYear = await createPackage({
                organizationId,
                type: STPackageType.Members,
                validAt: new Date(Date.now() - 10 * DAY),
                validUntil: new Date(Date.now() + 355 * DAY),
                removeAt: new Date(Date.now() + 385 * DAY),
            });
            return { lastYear, thisYear };
        }

        async function getMembersStatus(organizationId: string) {
            const organization = await Organization.getByID(organizationId);
            return organization!.meta.packages.packages.get(STPackageType.Members)!;
        }

        test('Restoring the balance also clears packages that were removed in the meantime', async () => {
            const { organization } = await createOrganizationWithAdmin();
            const { lastYear, thisYear } = await createRenewedPackages(organization.id);

            await STPackageService.markFailedPayment(organization.id);

            // Last year's package passes its removeAt date before the payment is restored
            lastYear.removeAt = new Date(Date.now() - DAY);
            await lastYear.save();

            const failedAt = new Date(Date.now() - 30 * DAY);
            for (const pack of [lastYear, thisYear]) {
                const p = (await STPackage.getByID(pack.id))!;
                p.meta.firstFailedPayment = failedAt;
                await p.save();
            }
            await STPackageService.updateOrganizationPackages(organization.id);
            expect((await getMembersStatus(organization.id)).isActive).toBe(false);

            await STPackageService.markBalanceRestored(organization.id);

            for (const pack of [lastYear, thisYear]) {
                const after = await STPackage.getByID(pack.id);
                expect(after!.meta.firstFailedPayment).toBeNull();
                expect(after!.meta.paymentFailedCount).toBe(0);
            }

            const status = await getMembersStatus(organization.id);
            expect(status.firstFailedPayment).toBeNull();
            expect(status.isActive).toBe(true);
        });

        test.each([
            { name: 'nothing is open', pricePaid: 10_00, pricePending: 0, cleared: true },
            { name: 'too much was paid', pricePaid: 11_00, pricePending: 0, cleared: true },
            { name: 'a part is still open', pricePaid: 9_00, pricePending: 0, cleared: false },
            { name: 'too much is pending', pricePaid: 0, pricePending: 11_00, cleared: false },
        ])(
            'A failed payment is cleared after a balance update: $cleared when $name',
            async ({ pricePaid, pricePending, cleared }) => {
                const { organization } = await createOrganizationWithAdmin();
                const membershipOrganization = await new OrganizationFactory({}).create();
                const platform = await Platform.getForEditing();
                platform.membershipOrganizationId = membershipOrganization.id;
                await platform.save();

                const { thisYear } = await createRenewedPackages(organization.id);
                await STPackageService.markFailedPayment(organization.id);

                const balanceItem = await new BalanceItemFactory({
                    organizationId: membershipOrganization.id,
                    payingOrganizationId: organization.id,
                    amount: 1,
                    unitPrice: 10_00,
                    pricePaid,
                    pricePending,
                }).create();
                BalanceItemService.scheduleUpdate(balanceItem);
                await BalanceItemService.flushCaches(membershipOrganization.id);

                const after = await STPackage.getByID(thisYear.id);
                expect(after!.meta.firstFailedPayment === null).toBe(cleared);
            },
        );
    });
});
