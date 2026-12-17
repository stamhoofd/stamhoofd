import type { Organization } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    Document,
    DocumentTemplateFactory,
    GroupFactory,
    Member,
    MemberFactory,
    MemberPlatformMembership,
    MemberResponsibilityRecordFactory,
    OrderFactory,
    OrganizationFactory,
    RegistrationFactory,
    RegistrationPeriod,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import {
    CartItem,
    DocumentStatus,
    Permissions,
    Product,
    ProductDateRange,
    RecordSettings,
    RecordTextAnswer,
    WebshopTimeSlot,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';

import { DataRetentionFactsLoader } from './DataRetentionFactsLoader.js';
import { DataRetentionPlannerSources } from './DataRetentionPlannerSources.js';

const longAgo = new Date('2018-08-31T00:00:00.000Z');
const later = new Date('2019-06-30T00:00:00.000Z');

function addDays(date: Date, days: number) {
    return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

async function createLoader({ reviewDates = false }: { reviewDates?: boolean } = {}) {
    const { periods } = await DataRetentionPlannerSources.load();
    return DataRetentionFactsLoader.create({ periods, reviewDates });
}

async function loadMember(member: Member) {
    const loader = await createLoader();
    const [facts] = await loader.loadMembersByIds([member.id], new Date());
    return facts;
}

async function createMembership(
    member: Member,
    organization: Organization,
    options: { locked?: boolean; deletedAt?: Date | null } = {},
) {
    const membership = new MemberPlatformMembership();
    membership.memberId = member.id;
    membership.membershipTypeId = uuidv4();
    membership.organizationId = organization.id;
    membership.periodId = organization.periodId;
    membership.startDate = longAgo;
    membership.endDate = longAgo;
    membership.locked = options.locked ?? false;
    membership.deletedAt = options.deletedAt ?? null;
    await membership.save();
}

async function createDocument(member: Member, organization: Organization, status: DocumentStatus) {
    const document = new Document();
    document.organizationId = organization.id;
    document.templateId = (await new DocumentTemplateFactory({ groups: [] }).create()).id;
    document.memberId = member.id;
    document.status = status;
    await document.save();
}

describe('DataRetentionFactsLoader', () => {
    describe('Members', () => {
        test('Loads when steps and answers were last checked, only when asked', async () => {
            const organization = await new OrganizationFactory({}).create();
            const member = await new MemberFactory({ organization }).create();
            const checkedAt = new Date('2025-03-01T10:00:00.000Z');
            const changedAt = new Date('2025-04-01T10:00:00.000Z');

            member.details.reviewTimes.markReviewed('details', checkedAt);
            const checked = RecordTextAnswer.create({
                settings: RecordSettings.create({ id: 'checked' }),
                value: 'a',
                reviewedAt: checkedAt,
            });
            const changed = RecordTextAnswer.create({
                settings: RecordSettings.create({ id: 'changed' }),
                value: 'b',
                reviewedAt: null,
            });
            changed.date = changedAt;
            member.details.recordAnswers.set('checked', checked);
            member.details.recordAnswers.set('changed', changed);
            await member.save();

            const registration = await new RegistrationFactory({ member, organization }).create();
            registration.registeredAt = checkedAt;
            registration.recordAnswers.set('checked', checked);
            await registration.save();

            const loader = await createLoader({ reviewDates: true });
            const [facts] = await loader.loadMembersByIds([member.id], new Date());
            expect(facts.reviewTimes).toEqual(new Map([['details', checkedAt]]));
            expect(facts.answerReviewDates).toEqual(
                new Map([
                    ['checked', checkedAt],
                    ['changed', changedAt],
                ]),
            );
            expect(facts.registrations.map((r) => r.answerReviewDates)).toEqual([
                new Map([['checked', checkedAt]]),
            ]);

            const withoutDates = await loadMember(member);
            expect(withoutDates.reviewTimes).toEqual(new Map());
            expect(withoutDates.answerReviewDates).toEqual(new Map());
        });

        test('A registration ends at its own end date, or else at the end of its group', async () => {
            const organization = await new OrganizationFactory({}).create();
            const period = (await RegistrationPeriod.getByID(organization.periodId))!;
            const member = await new MemberFactory({ organization }).create();

            const withEndDate = await new RegistrationFactory({ member, organization }).create();
            withEndDate.registeredAt = period.startDate;
            withEndDate.endDate = addDays(period.startDate, 30);
            await withEndDate.save();

            const group = await new GroupFactory({ organization }).create();
            group.settings.endDate = addDays(period.startDate, 60);
            await group.save();
            const inGroup = await new RegistrationFactory({ member, group }).create();
            inGroup.registeredAt = period.startDate;
            await inGroup.save();

            const facts = await loadMember(member);
            expect(
                facts.registrations.map((r) => r.endDate).sort((a, b) => a.getTime() - b.getTime()),
            ).toEqual([addDays(period.startDate, 30), addDays(period.startDate, 60)]);
        });

        test('A group end date before the start of its period is ignored: the registration ends at the end of the period', async () => {
            const organization = await new OrganizationFactory({}).create();
            const period = (await RegistrationPeriod.getByID(organization.periodId))!;
            const member = await new MemberFactory({ organization }).create();

            // A group that was reused in a new period without updating its dates
            const group = await new GroupFactory({ organization }).create();
            group.settings.endDate = addDays(period.startDate, -365);
            await group.save();
            const registration = await new RegistrationFactory({ member, group }).create();
            registration.registeredAt = addDays(period.startDate, 30);
            await registration.save();

            const facts = await loadMember(member);
            expect(facts.registrations.map((r) => r.endDate)).toEqual([period.endDate]);
        });

        test('A registration never ends before it was registered', async () => {
            const organization = await new OrganizationFactory({}).create();
            const period = (await RegistrationPeriod.getByID(organization.periodId))!;
            const member = await new MemberFactory({ organization }).create();

            const group = await new GroupFactory({ organization }).create();
            group.settings.endDate = addDays(period.startDate, 30);
            await group.save();
            const registration = await new RegistrationFactory({ member, group }).create();
            registration.registeredAt = addDays(period.startDate, 90);
            await registration.save();

            const facts = await loadMember(member);
            expect(facts.registrations.map((r) => r.endDate)).toEqual([
                addDays(period.startDate, 90),
            ]);
        });

        test('A registration that was deactivated earlier ends at the deactivation', async () => {
            const organization = await new OrganizationFactory({}).create();
            const member = await new MemberFactory({ organization }).create();
            const registration = await new RegistrationFactory({ member, organization }).create();
            registration.endDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
            registration.deactivatedAt = longAgo;
            await registration.save();

            const facts = await loadMember(member);
            expect(facts.registrations).toEqual([
                expect.objectContaining({
                    id: registration.id,
                    groupId: registration.groupId,
                    organizationId: organization.id,
                    endDate: longAgo,
                }),
            ]);
        });

        test('A registration that only reserved a place is left out', async () => {
            const organization = await new OrganizationFactory({}).create();
            const member = await new MemberFactory({ organization }).create();
            const registration = await new RegistrationFactory({ member, organization }).create();
            registration.registeredAt = null;
            await registration.save();

            expect((await loadMember(member)).registrations).toHaveLength(0);
        });

        test('Only a membership that is locked or has a balance item counts as charged, and deleted memberships are left out', async () => {
            const organization = await new OrganizationFactory({}).create();
            const member = await new MemberFactory({ organization }).create();
            await createMembership(member, organization);
            await createMembership(member, organization, { locked: true });
            await createMembership(member, organization, { deletedAt: new Date() });

            const facts = await loadMember(member);
            expect(facts.memberships.map((m) => m.isCharged).sort()).toEqual([false, true]);
        });

        test('Deleted documents are left out', async () => {
            const organization = await new OrganizationFactory({}).create();
            const withDocument = await new MemberFactory({ organization }).create();
            const withDeletedDocument = await new MemberFactory({ organization }).create();
            await createDocument(withDocument, organization, DocumentStatus.Published);
            await createDocument(withDeletedDocument, organization, DocumentStatus.Deleted);

            expect((await loadMember(withDocument)).hasDocument).toBe(true);
            expect((await loadMember(withDeletedDocument)).hasDocument).toBe(false);
        });

        test('Only a responsibility that did not end yet is active', async () => {
            const organization = await new OrganizationFactory({}).create();
            const active = await new MemberFactory({ organization }).create();
            await new MemberResponsibilityRecordFactory({
                member: active,
                organizationId: organization.id,
            }).create();
            const ended = await new MemberFactory({ organization }).create();
            await new MemberResponsibilityRecordFactory({
                member: ended,
                organizationId: organization.id,
                endDate: longAgo,
            }).create();

            expect((await loadMember(active)).hasActiveResponsibility).toBe(true);
            expect((await loadMember(ended)).hasActiveResponsibility).toBe(false);
        });

        test("Only the member's own admin account counts, not a parent's admin account", async () => {
            const organization = await new OrganizationFactory({}).create();
            const permissions = Permissions.create({ level: PermissionLevel.Full });

            const admin = await new MemberFactory({ organization }).create();
            const adminUser = await new UserFactory({ organization, permissions }).create();
            adminUser.memberId = admin.id;
            await adminUser.save();
            await Member.users.link(admin, [adminUser]);

            const child = await new MemberFactory({ organization }).create();
            const parentUser = await new UserFactory({ organization, permissions }).create();
            await Member.users.link(child, [parentUser]);

            expect((await loadMember(admin)).hasAdminAccount).toBe(true);
            expect((await loadMember(child)).hasAdminAccount).toBe(false);
        });

        test('An open or pending amount is an open balance, a paid one is not', async () => {
            const organization = await new OrganizationFactory({}).create();
            const open = await new MemberFactory({ organization }).create();
            await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: open.id,
                amount: 1,
                unitPrice: 10_00,
            }).create();
            const paid = await new MemberFactory({ organization }).create();
            await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: paid.id,
                amount: 1,
                unitPrice: 10_00,
                pricePaid: 10_00,
            }).create();

            expect((await loadMember(open)).hasOpenBalance).toBe(true);
            expect((await loadMember(paid)).hasOpenBalance).toBe(false);
        });

        test('Batches continue after the last id, until there are no members left', async () => {
            const organization = await new OrganizationFactory({}).create();
            const created = [
                await new MemberFactory({ organization }).create(),
                await new MemberFactory({ organization }).create(),
                await new MemberFactory({ organization }).create(),
            ];
            const loader = await createLoader();

            const ids: string[] = [];
            let afterId: string | null = null;
            for (;;) {
                const batch = await loader.loadMemberBatch(afterId, 2, new Date(), [
                    organization.id,
                ]);
                if (!batch) {
                    break;
                }
                expect(batch.facts.length).toBeLessThanOrEqual(2);
                ids.push(...batch.facts.map((f) => f.id));
                afterId = batch.lastId;
            }
            expect(ids).toEqual(created.map((m) => m.id).sort());
        });
    });

    describe('Orders', () => {
        test('The event date is the latest time slot or product end date', async () => {
            const organization = await new OrganizationFactory({}).create();
            const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

            const withoutDate = await new OrderFactory({ webshop }).create();

            const withTimeSlot = await new OrderFactory({ webshop }).create();
            withTimeSlot.data.timeSlot = WebshopTimeSlot.create({ date: longAgo });
            await withTimeSlot.save();

            const withBoth = await new OrderFactory({ webshop }).create();
            withBoth.data.timeSlot = WebshopTimeSlot.create({ date: longAgo });
            const product = Product.create({
                dateRange: ProductDateRange.create({ startDate: longAgo, endDate: later }),
            });
            withBoth.data.cart.items.push(
                CartItem.create({ product, productPrice: product.prices[0] }),
            );
            await withBoth.save();

            const loader = await createLoader();
            const batch = await loader.loadOrderBatch(null, 100, organization.id);
            const eventDates = new Map(batch!.facts.map((f) => [f.id, f.eventDate]));

            expect(eventDates.get(withoutDate.id)).toBeNull();
            expect(eventDates.get(withTimeSlot.id)?.getTime()).toBe(longAgo.getTime());
            expect(eventDates.get(withBoth.id)?.getTime()).toBe(later.getTime());
        });

        test('Anonymized orders are left out, and an open amount is an open balance', async () => {
            const organization = await new OrganizationFactory({}).create();
            const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
            const anonymized = await new OrderFactory({ webshop }).create();
            anonymized.anonymizedAt = new Date();
            await anonymized.save();
            const open = await new OrderFactory({ webshop }).create();
            await new BalanceItemFactory({
                organizationId: organization.id,
                orderId: open.id,
                amount: 1,
                unitPrice: 10_00,
            }).create();

            const loader = await createLoader();
            const batch = await loader.loadOrderBatch(null, 100, organization.id);

            expect(batch!.facts).toEqual([
                expect.objectContaining({ id: open.id, hasOpenBalance: true }),
            ]);
        });
    });

    describe('Accounts', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'organization');
        });

        test('Accounts are returned with what keeps them, without API users', async () => {
            const organization = await new OrganizationFactory({}).create();

            const unlinked = await new UserFactory({ organization }).create();
            unlinked.lastActiveAt = longAgo;
            await unlinked.save();

            const parent = await new UserFactory({ organization }).create();
            const member = await new MemberFactory({ organization }).create();
            await Member.users.link(member, [parent]);

            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const debtor = await new UserFactory({ organization }).create();
            await new BalanceItemFactory({
                organizationId: organization.id,
                userId: debtor.id,
                amount: 1,
                unitPrice: 10_00,
            }).create();

            await new UserFactory({ organization, apiUser: true }).create();

            const loader = await createLoader();
            const batch = await loader.loadAccountBatch(null, 100, organization.id);
            const byId = new Map(batch!.facts.map((facts) => [facts.id, facts]));

            expect(byId.size).toBe(4);
            expect(byId.get(unlinked.id)).toEqual({
                id: unlinked.id,
                organizationId: organization.id,
                lastActiveAt: longAgo,
                createdAt: expect.any(Date),
                hasAdminPermissions: false,
                hasLinkedMember: false,
                hasOpenBalance: false,
            });
            expect(byId.get(parent.id)).toMatchObject({ hasLinkedMember: true });
            expect(byId.get(admin.id)).toMatchObject({ hasAdminPermissions: true });
            expect(byId.get(debtor.id)).toMatchObject({ hasOpenBalance: true });
        });
    });
});
