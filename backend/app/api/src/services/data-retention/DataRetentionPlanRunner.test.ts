import { EmailMocker } from '@stamhoofd/email';
import type { Member, Organization } from '@stamhoofd/models';
import {
    AuditLog,
    BalanceItemFactory,
    DataRetentionPlan,
    DataRetentionPlannedItem,
    DataRetentionPolicy,
    DataRetentionRun,
    EmailTemplateFactory,
    GroupFactory,
    Member as MemberModel,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    Platform,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import {
    AuditLogType,
    DataRetentionAction,
    DataRetentionCancelReason,
    DataRetentionHoldReason,
    DataRetentionKey,
    EmailTemplateType,
    MemberDetails,
    Permissions,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { TenantContext } from '../../helpers/TenantContext.js';
import { DataRetentionPlanRunner } from './DataRetentionPlanRunner.js';
import { DataRetentionPlanService } from './DataRetentionPlanService.js';

// 1 January 2027, 2 AM in Belgium: the plan runs on 1 February
const january = new Date('2027-01-01T01:00:00.000Z');
const february = new Date('2027-02-01T01:00:00.000Z');
// The term of members (5 years) passes on 1 January 2027
const lastRegistrationEnd = new Date('2021-12-31T23:00:00.000Z');

async function setFlags(flags: string[]) {
    const platform = await Platform.getForEditing();
    platform.config.featureFlags = flags;
    await platform.save();
}

async function run(now: Date) {
    const dataRetentionRun = await DataRetentionRun.getOrCreate(
        TenantContext.currentOrRoot.tenantId,
    );
    const done = await DataRetentionPlanRunner.continueRun(dataRetentionRun, {
        now,
        deadline: new Date(Date.now() + 60_000),
    });
    expect(done).toBe(true);
}

/**
 * In userMode platform, members have no organizationId: this keeps the organization they registered at.
 */
const organizations = new Map<string, Organization>();

async function createMember(name: string, registrationEnd = lastRegistrationEnd) {
    const organization = await new OrganizationFactory({}).create();
    const member = await new MemberFactory({ organization }).create();
    member.details = MemberDetails.create({ firstName: name, lastName: 'Retentie' });
    await member.save();
    organizations.set(member.id, organization);
    await register(member, registrationEnd);
    return member;
}

async function register(member: Member, endDate: Date) {
    const group = await new GroupFactory({ organization: organizations.get(member.id)! }).create();
    const registration = await new RegistrationFactory({ member, group }).create();
    registration.endDate = endDate;
    await registration.save();
}

async function getPlan(periodStart: Date) {
    return await DataRetentionPlan.select()
        .where('organizationId', null)
        .where('periodStart', periodStart)
        .first(true);
}

async function getItem(planId: string, memberId: string) {
    return await DataRetentionPlannedItem.select()
        .where('planId', planId)
        .where('objectId', memberId)
        .first(false);
}

const januaryPeriodStart = new Date('2026-12-31T23:00:00.000Z');

describe('DataRetentionPlanRunner', () => {
    beforeAll(async () => {
        await new EmailTemplateFactory({
            type: EmailTemplateType.DataRetentionPlanRecorded,
            subject: 'Vanaf {{dataRetentionDate}} worden gegevens gewist',
            html: '<p>{{dataRetentionWarnings}}</p><p>{{dataRetentionCounts}}</p><p>{{dataRetentionPlanUrl}}</p>',
            text: '{{dataRetentionWarnings}} {{dataRetentionCounts}} {{dataRetentionPlanUrl}}',
        }).create();
    });

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        await DataRetentionRun.delete();
        await DataRetentionPlan.delete();
        await DataRetentionPolicy.delete();
    });

    test('Records the plan, emails the main administrators without names, and only executes what is still due', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const anonymized = await createMember('Anoniem');
        const registersAgain = await createMember('Opnieuw');
        const held = await createMember('Bewaard');
        await new BalanceItemFactory({
            organizationId: organizations.get(held.id)!.id,
            memberId: held.id,
            amount: 1,
            unitPrice: 10_00,
            pricePaid: 0,
        }).create();

        const sentBefore = await EmailMocker.transactional.getSucceededCount();
        await run(january);

        const plan = await getPlan(januaryPeriodStart);
        expect(plan.recordedAt).toEqual(january);
        expect(plan.executeAt).toEqual(new Date('2027-01-31T23:00:00.000Z'));
        expect((await getItem(plan.id, anonymized.id))?.action).toBe(DataRetentionAction.Anonymize);
        expect((await getItem(plan.id, registersAgain.id))?.action).toBe(
            DataRetentionAction.Anonymize,
        );
        expect((await getItem(plan.id, held.id))?.heldBy).toEqual([
            DataRetentionHoldReason.OpenBalance,
        ]);

        const recordedLog = await AuditLog.select()
            .where('type', AuditLogType.DataRetentionPlanRecorded)
            .where('objectId', plan.id)
            .first(true);
        expect(recordedLog.replacements.get('counts')?.value).toContain('Leden anonimiseren: ');

        const emails = (await EmailMocker.transactional.getSucceededEmails()).slice(sentBefore);
        const email = emails.find((e) => JSON.stringify(e.to).includes(admin.email));
        expect(email).toBeDefined();
        expect(email!.html).toContain('Leden anonimiseren');
        for (const name of ['Anoniem', 'Opnieuw', 'Bewaard', 'Retentie']) {
            expect(email!.html).not.toContain(name);
            expect(email!.text).not.toContain(name);
        }

        // Registering again moves the start of the term: the member is not anonymized, even though it was in the plan
        await register(registersAgain, new Date('2027-06-30T22:00:00.000Z'));

        await run(february);

        expect((await MemberModel.getByID(anonymized.id))!.anonymizedAt).not.toBeNull();
        expect((await MemberModel.getByID(registersAgain.id))!.anonymizedAt).toBeNull();
        expect((await MemberModel.getByID(held.id))!.anonymizedAt).toBeNull();

        const closed = await DataRetentionPlan.getByID(plan.id);
        expect(closed!.closedAt).toEqual(february);
        expect(
            closed!.executedCounts!.find((row) => row.action === DataRetentionAction.Anonymize)!
                .count,
        ).toBeGreaterThanOrEqual(1);
        expect(await DataRetentionPlannedItem.select().where('planId', plan.id).count()).toBe(0);

        const executedLog = await AuditLog.select()
            .where('type', AuditLogType.DataRetentionPlanExecuted)
            .where('objectId', plan.id)
            .first(true);
        expect(executedLog.replacements.get('counts')?.value).toContain('Leden anonimiseren: ');
    });

    test('Without the execute flag, plans are recorded but never executed and nobody is emailed', async () => {
        await setFlags(['data-retention']);
        const member = await createMember('Enkel gepland');

        const sentBefore = await EmailMocker.transactional.getSucceededCount();
        await run(january);
        expect(await EmailMocker.transactional.getSucceededCount()).toBe(sentBefore);

        const plan = await getPlan(januaryPeriodStart);
        expect(await getItem(plan.id, member.id)).not.toBeNull();

        await run(february);
        expect((await MemberModel.getByID(member.id))!.anonymizedAt).toBeNull();
        const closed = await DataRetentionPlan.getByID(plan.id);
        expect(closed!.closedAt).toEqual(february);
        expect(closed!.executedCounts).toBeNull();
    });

    test('Runs only once per period', async () => {
        await setFlags(['data-retention']);
        await run(january);
        const plans = await DataRetentionPlan.select().fetch();

        await run(new Date('2027-01-02T01:00:00.000Z'));
        expect(await DataRetentionPlan.select().fetch()).toHaveLength(plans.length);
    });

    test('Recalculating marks what is not due anymore with a reason, and the mark stays', async () => {
        await setFlags(['data-retention']);
        const extended = await createMember('Langer');
        const deleted = await createMember('Verwijderd');
        const responsible = await createMember('Functie');
        const registered = await createMember('Ingeschreven');
        const due = await createMember('Blijft');

        await run(january);
        const plan = await getPlan(januaryPeriodStart);

        // A longer term only applies to members of this organization in userMode organization: change the start instead
        await register(registered, new Date('2027-06-30T22:00:00.000Z'));
        await deleted.delete();
        await new MemberResponsibilityRecordFactory({
            member: responsible,
            organizationId: organizations.get(responsible.id)!.id,
            endDate: null,
        }).create();

        // Extending the term of members cancels every member in the plan: check that one first, on its own
        await DataRetentionPlanService.recalculate(plan, january);
        expect((await getItem(plan.id, registered.id))!.cancelReason).toBe(
            DataRetentionCancelReason.LaterStart,
        );
        expect((await getItem(plan.id, deleted.id))!.cancelReason).toBe(
            DataRetentionCancelReason.Deleted,
        );
        expect((await getItem(plan.id, responsible.id))!.cancelReason).toBe(
            DataRetentionCancelReason.Held,
        );
        expect((await getItem(plan.id, due.id))!.cancelReason).toBeNull();
        expect((await getItem(plan.id, extended.id))!.cancelReason).toBeNull();

        const policy = new DataRetentionPolicy();
        policy.tenantId = TenantContext.currentOrRoot.tenantId;
        policy.key = DataRetentionKey.Members;
        policy.months = 120;
        await policy.save();

        await DataRetentionPlanService.recalculate(plan, january);
        expect((await getItem(plan.id, extended.id))!.cancelReason).toBe(
            DataRetentionCancelReason.TermExtended,
        );

        // Shortening the term again does not bring it back: it is in a later plan
        await policy.delete();
        await DataRetentionPlanService.recalculate(plan, january);
        expect((await getItem(plan.id, extended.id))!.cancelReason).toBe(
            DataRetentionCancelReason.TermExtended,
        );

        const summary = await DataRetentionPlanService.getSummary(null, january);
        expect(summary.recalculatedAt).toEqual(january);
        expect(summary.cancelled.map((row) => row.reason)).toEqual(
            expect.arrayContaining([
                DataRetentionCancelReason.TermExtended,
                DataRetentionCancelReason.LaterStart,
                DataRetentionCancelReason.Held,
                DataRetentionCancelReason.Deleted,
            ]),
        );
    });
});
