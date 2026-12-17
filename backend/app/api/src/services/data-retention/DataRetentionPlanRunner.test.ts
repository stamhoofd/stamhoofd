import { EmailMocker } from '@stamhoofd/email';
import type { Member, Organization } from '@stamhoofd/models';
import {
    AuditLog,
    BalanceItem,
    BalanceItemFactory,
    BalanceItemPayment,
    CachedBalance,
    DataRetentionPlan,
    DataRetentionPlannedItem,
    DataRetentionPolicy,
    DataRetentionRun,
    DataRetentionRunPhase,
    Document,
    DocumentTemplateFactory,
    Email,
    EmailRecipient,
    EmailTemplateFactory,
    GroupFactory,
    Invoice,
    InvoicedBalanceItem,
    InvoiceNumberCounter,
    Member as MemberModel,
    RegistrationPeriod as RegistrationPeriodModel,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    Order,
    OrderFactory,
    OrganizationFactory,
    Payment,
    Platform,
    Registration,
    RegistrationFactory,
    User,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import {
    AuditLogReplacement,
    AuditLogType,
    DataRetentionAction,
    DataRetentionCancelReason,
    DataRetentionHoldReason,
    DataRetentionKey,
    DataRetentionObjectType,
    DataRetentionOrderField,
    DocumentData,
    EmailStatus,
    EmailTemplateType,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    getAuditLogTypeReplacements,
    getDataRetentionAuditLogTypeKey,
    getDataRetentionOrderFieldKey,
    getDataRetentionRecordCategoryKey,
    MemberDetails,
    Permissions,
    RecordAnswer,
    RecordCategory,
    RecordSettings,
    RecordType,
    DataRetentionPlanStatisticMetric,
} from '@stamhoofd/structures';
import type { RecordTextAnswer } from '@stamhoofd/structures';
import { SQL } from '@stamhoofd/node-sql';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { InvoiceCounter } from '@stamhoofd/models/helpers/InvoiceCounter.js';
import { OrganizationInvoiceSettings } from '@stamhoofd/structures/OrganizationInvoiceSettings.js';
import { PaymentSettlement } from '@stamhoofd/models/models/PaymentSettlement.js';
import { Settlement } from '@stamhoofd/models/models/Settlement.js';

import { TenantContext } from '../../helpers/TenantContext.js';
import { BalanceItemService } from '../BalanceItemService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { DataRetentionAuditLogPlanner } from './DataRetentionAuditLogPlanner.js';
import { DataRetentionPaymentGroupLoader } from './DataRetentionPaymentGroupLoader.js';
import { DataRetentionPaymentPlanner } from './DataRetentionPaymentPlanner.js';
import { DataRetentionPlanEmail } from './DataRetentionPlanEmail.js';
import { DataRetentionPlanRunner } from './DataRetentionPlanRunner.js';
import { createDataRetentionPlanners } from './DataRetentionPlanService.js';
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

/**
 * In userMode platform, registrations are only anonymized once their working year is locked: pass locked false to test that.
 */
async function register(
    member: Member,
    endDate: Date,
    { locked = true }: { locked?: boolean } = {},
) {
    const group = await new GroupFactory({ organization: organizations.get(member.id)! }).create();
    const registration = await new RegistrationFactory({ member, group }).create();
    registration.registeredAt = endDate;
    registration.endDate = endDate;
    await registration.save();
    await RegistrationPeriodModel.update()
        .set('locked', locked)
        .where('id', registration.periodId)
        .update();
    return registration;
}

async function setTerm(key: string, months: number | null, organizationId: string | null = null) {
    const policy = new DataRetentionPolicy();
    policy.tenantId = TenantContext.currentOrRoot.tenantId;
    policy.organizationId = organizationId;
    policy.key = key;
    policy.months = months;
    await policy.save();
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

function textAnswer(record: RecordSettings, value: string) {
    const answer = RecordAnswer.createDefaultAnswer(record) as RecordTextAnswer;
    answer.value = value;
    return answer;
}

async function getItems(objectId: string) {
    return await DataRetentionPlannedItem.select().where('objectId', objectId).fetch();
}

async function getOrganizationPlan(organizationId: string, periodStart = januaryPeriodStart) {
    return await DataRetentionPlan.select()
        .where('organizationId', organizationId)
        .where('periodStart', periodStart)
        .first(true);
}

async function createAuditLog(
    type: AuditLogType,
    createdAt: Date,
    {
        organizationId = null,
        objectId = null,
    }: { organizationId?: string | null; objectId?: string | null } = {},
) {
    const log = new AuditLog();
    log.type = type;
    log.organizationId = organizationId;
    log.objectId = objectId;
    for (const key of getAuditLogTypeReplacements(type)) {
        log.replacements.set(key, AuditLogReplacement.create({ value: 'Test' }));
    }
    log.createdAt = createdAt;
    await log.save();
    return log;
}

async function createPaymentFor(
    balanceItems: BalanceItem[],
    date: Date,
    {
        organizationId = balanceItems[0].organizationId,
        invoiceId = null,
    }: { organizationId?: string; invoiceId?: string | null } = {},
) {
    const payment = new Payment();
    payment.organizationId = organizationId;
    payment.payingOrganizationId = balanceItems[0].payingOrganizationId;
    payment.method = PaymentMethod.Transfer;
    payment.status = PaymentStatus.Succeeded;
    payment.price = balanceItems.reduce((sum, item) => sum + item.unitPrice, 0);
    payment.invoiceId = invoiceId;
    payment.createdAt = date;
    payment.paidAt = date;
    await payment.save();
    for (const item of balanceItems) {
        const link = new BalanceItemPayment();
        link.organizationId = organizationId;
        link.balanceItemId = item.id;
        link.paymentId = payment.id;
        link.price = item.unitPrice;
        await link.save();
    }
    await BalanceItem.updatePricePaid(balanceItems.map((item) => item.id));
    return payment;
}

async function createInvoiceFor(balanceItems: BalanceItem[], number: string, date: Date) {
    const invoice = new Invoice();
    invoice.organizationId = balanceItems[0].organizationId;
    invoice.number = number;
    invoice.invoicedAt = date;
    invoice.createdAt = date;
    await invoice.save();
    for (const item of balanceItems) {
        const line = new InvoicedBalanceItem();
        line.organizationId = invoice.organizationId;
        line.invoiceId = invoice.id;
        line.balanceItemId = item.id;
        line.name = 'Test';
        line.unitPrice = item.unitPrice;
        line.balanceInvoicedAmount = item.unitPrice;
        await line.save();
    }
    return invoice;
}

async function createBalanceItem(
    organizationId: string,
    createdAt: Date,
    extra: { memberId?: string; payingOrganizationId?: string } = {},
) {
    return await new BalanceItemFactory({
        organizationId,
        amount: 1,
        unitPrice: 10_00,
        createdAt,
        ...extra,
    }).create();
}

async function getPaymentGroupItems(planId: string) {
    return await DataRetentionPlannedItem.select()
        .where('planId', planId)
        .where('objectType', DataRetentionObjectType.PaymentGroup)
        .fetch();
}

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

    test('In userMode platform, a member is only anonymized once all its working years with a registration are locked', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const member = await createMember('Werkjaar');
        const [registration] = await Registration.select().where('memberId', member.id).fetch();
        await RegistrationPeriodModel.update()
            .set('locked', false)
            .where('id', registration.periodId)
            .update();

        await run(january);
        const plan = await getPlan(januaryPeriodStart);
        expect((await getItem(plan.id, member.id))?.heldBy).toEqual([
            DataRetentionHoldReason.PeriodNotLocked,
        ]);

        // Locking the working year lets the next plan anonymize the member
        await RegistrationPeriodModel.update()
            .set('locked', true)
            .where('id', registration.periodId)
            .update();
        await run(february);
        expect((await MemberModel.getByID(member.id))!.anonymizedAt).toBeNull();
        const februaryPlan = await getPlan(new Date('2027-01-31T23:00:00.000Z'));
        const item = await getItem(februaryPlan.id, member.id);
        expect(item?.action).toBe(DataRetentionAction.Anonymize);
        expect(item?.heldBy ?? []).toEqual([]);
    });

    test('Records the plan, emails the main administrators without names, and only executes what is still due', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const anonymized = await createMember('Anoniem');
        const [anonymizedRegistration] = await Registration.select()
            .where('memberId', anonymized.id)
            .fetch();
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

        // The registration moved to its own anonymized member
        expect(await MemberModel.getByID(anonymized.id)).toBeUndefined();
        const movedTo = (await Registration.getByID(anonymizedRegistration.id))!.memberId;
        expect((await MemberModel.getByID(movedTo))!.anonymizedAt).not.toBeNull();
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

    test('A plan recorded without the execute flag is not executed when the flag is turned on later: nobody was emailed', async () => {
        await setFlags(['data-retention']);
        const member = await createMember('Niet aangekondigd');

        await run(january);
        const plan = await getPlan(januaryPeriodStart);
        expect(await getItem(plan.id, member.id)).not.toBeNull();

        await setFlags(['data-retention', 'data-retention-execute']);
        await run(february);

        expect((await MemberModel.getByID(member.id))!.anonymizedAt).toBeNull();
        const closed = await DataRetentionPlan.getByID(plan.id);
        expect(closed!.closedAt).toEqual(february);
        expect(closed!.executedCounts).toBeNull();
        expect(closed!.announcedAt).toBeNull();

        // The plan recorded in February is announced, so it runs in March
        const februaryPlan = await getPlan(new Date('2027-01-31T23:00:00.000Z'));
        expect(februaryPlan.announcedAt).toEqual(february);
        expect(await getItem(februaryPlan.id, member.id)).not.toBeNull();
    });

    test('A plan recorded more than a week into its period is not announced or executed: the notice would be too short', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const member = await createMember('Te laat');

        const sentBefore = await EmailMocker.transactional.getSucceededCount();
        await run(new Date('2027-01-10T01:00:00.000Z'));
        expect(await EmailMocker.transactional.getSucceededCount()).toBe(sentBefore);

        const plan = await getPlan(januaryPeriodStart);
        expect(plan.recordedAt).not.toBeNull();
        expect(plan.announcedAt).toBeNull();
        expect(await getItem(plan.id, member.id)).not.toBeNull();

        await run(february);
        expect((await MemberModel.getByID(member.id))!.anonymizedAt).toBeNull();
        expect((await DataRetentionPlan.getByID(plan.id))!.closedAt).toEqual(february);
    });

    test('A plan whose email failed is emailed by the next call, and executed, without holding the other plans', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const member = await createMember('E-mail mislukt');
        const organization = await new OrganizationFactory({}).create();
        await createAuditLog(AuditLogType.GroupEdited, new Date('2024-06-01T10:00:00.000Z'), {
            organizationId: organization.id,
        });

        const send = DataRetentionPlanEmail.send.bind(DataRetentionPlanEmail);
        const spy = vi
            .spyOn(DataRetentionPlanEmail, 'send')
            .mockImplementation(async (plan, previous) => {
                if (plan.organizationId === null) {
                    throw new Error('Email failed');
                }
                await send(plan, previous);
            });
        const dataRetentionRun = await DataRetentionRun.getOrCreate(
            TenantContext.currentOrRoot.tenantId,
        );
        try {
            expect(
                await DataRetentionPlanRunner.continueRun(dataRetentionRun, {
                    now: january,
                    deadline: new Date(Date.now() + 60_000),
                }),
            ).toBe(false);
        } finally {
            spy.mockRestore();
        }

        const plan = await getPlan(januaryPeriodStart);
        expect(plan.recordedAt).not.toBeNull();
        expect(plan.announcedAt).toBeNull();
        expect((await getOrganizationPlan(organization.id)).announcedAt).toEqual(january);

        await run(january);
        expect((await DataRetentionPlan.getByID(plan.id))!.announcedAt).toEqual(january);

        // Anonymized: its registration moved to its own anonymized member
        await run(february);
        expect(await MemberModel.getByID(member.id)).toBeUndefined();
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

    test('Anonymizes registrations after their term, keeps their balance items, and keeps the terms of the member starting after them', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        await setTerm(DataRetentionKey.Registrations, 24);

        const registrationEnd = new Date('2023-12-31T23:00:00.000Z');
        const member = await createMember('Inschrijving', registrationEnd);
        const [registration] = await Registration.select().where('memberId', member.id).fetch();
        const balanceItem = await new BalanceItemFactory({
            organizationId: organizations.get(member.id)!.id,
            memberId: member.id,
            registrationId: registration.id,
            amount: 1,
            unitPrice: 10_00,
            pricePaid: 10_00,
        }).create();

        await run(january);
        const plan = await getPlan(januaryPeriodStart);
        const item = await getItem(plan.id, registration.id);
        expect(item?.objectType).toBe(DataRetentionObjectType.Registration);
        expect(item?.action).toBe(DataRetentionAction.Anonymize);
        expect(item?.key).toBe(DataRetentionKey.Registrations);
        // The member itself is not due: its term starts at the end of the registration
        expect(await getItem(plan.id, member.id)).toBeNull();

        await run(february);
        // The registration still counts in its group, on its own anonymized member
        const moved = (await Registration.getByID(registration.id))!;
        expect(moved.groupId).toBe(registration.groupId);
        expect((await MemberModel.getByID(moved.memberId))!.anonymizedAt).not.toBeNull();
        expect((await BalanceItem.getByID(balanceItem.id))!.registrationId).toBeNull();
        const updated = (await MemberModel.getByID(member.id))!;
        expect(updated.lastDeletedRegistrationEndAt).toEqual(registrationEnd);

        // The registration deleted by data retention still counts: the member is not deleted as a member without registrations
        expect(await DataRetentionPlannedItem.select().where('objectId', member.id).count()).toBe(
            0,
        );
        await run(new Date('2027-03-01T01:00:00.000Z'));
        expect(await MemberModel.getByID(member.id)).toBeDefined();
        expect(await DataRetentionPlannedItem.select().where('objectId', member.id).count()).toBe(
            0,
        );
    });

    test('Orders are in the plan of their organization: anonymized after their term, held with an open balance, and fields are erased sooner', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const organization = await new OrganizationFactory({}).create();
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
        await setTerm(
            getDataRetentionOrderFieldKey(DataRetentionOrderField.EmailAddress),
            12,
            organization.id,
        );

        const createOrder = async (createdAt: Date, firstName: string) => {
            const order = await new OrderFactory({ webshop, firstName }).create();
            order.createdAt = createdAt;
            await order.save();
            return order;
        };
        const old = await createOrder(new Date('2023-06-01T10:00:00.000Z'), 'Oud');
        const held = await createOrder(new Date('2023-06-01T10:00:00.000Z'), 'Openstaand');
        await new BalanceItemFactory({
            organizationId: organization.id,
            orderId: held.id,
            amount: 1,
            unitPrice: 10_00,
            pricePaid: 0,
        }).create();
        const recent = await createOrder(new Date('2025-06-01T10:00:00.000Z'), 'Recent');

        await run(january);
        const plan = await DataRetentionPlan.select()
            .where('organizationId', organization.id)
            .where('periodStart', januaryPeriodStart)
            .first(true);
        expect((await getItems(old.id)).map((item) => item.action)).toEqual([
            DataRetentionAction.Anonymize,
        ]);
        // Anonymizing is held, erasing the email address sooner is not
        const heldItems = await getItems(held.id);
        expect(
            heldItems.find((item) => item.action === DataRetentionAction.Anonymize)?.heldBy,
        ).toEqual([DataRetentionHoldReason.OpenBalance]);
        expect(
            heldItems.find((item) => item.action === DataRetentionAction.EraseData)?.heldBy,
        ).toBeNull();
        const erase = await getItem(plan.id, recent.id);
        expect(erase?.action).toBe(DataRetentionAction.EraseData);
        expect(erase?.fields?.orderField).toBe(DataRetentionOrderField.EmailAddress);

        await run(february);
        const anonymized = (await Order.getByID(old.id))!;
        expect(anonymized.anonymizedAt).not.toBeNull();
        expect(anonymized.data.customer.firstName).toBe('');
        expect((await Order.getByID(held.id))!.anonymizedAt).toBeNull();
        const erased = (await Order.getByID(recent.id))!;
        expect(erased.data.customer.email).toBe('');
        expect(erased.data.customer.firstName).toBe('Recent');
    });

    test('Answers to questions that were deleted are erased in the next plan, also when another organization still asks its own question', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const kept = RecordSettings.create({ id: 'kept-question', type: RecordType.Text });
        const deleted = RecordSettings.create({ id: 'deleted-question', type: RecordType.Text });
        const deletedOnRegistration = RecordSettings.create({
            id: 'deleted-registration-question',
            type: RecordType.Text,
        });
        const deletedOnOrder = RecordSettings.create({
            id: 'deleted-order-question',
            type: RecordType.Text,
        });
        const keptOnOrder = RecordSettings.create({
            id: 'kept-order-question',
            type: RecordType.Text,
        });

        // Organization A still asks its question, organization B deleted its question
        const organizationA = await new OrganizationFactory({}).create();
        organizationA.meta.recordsConfiguration.recordCategories = [
            RecordCategory.create({ id: 'category-a', records: [kept] }),
        ];
        await organizationA.save();
        const organizationB = await new OrganizationFactory({}).create();

        const member = await new MemberFactory({ organization: organizationA }).create();
        member.details = MemberDetails.create({
            firstName: 'Twee',
            lastName: 'Verenigingen',
            recordAnswers: new Map([
                [kept.id, textAnswer(kept, 'Blijft')],
                [deleted.id, textAnswer(deleted, 'Verdwijnt')],
            ]),
        });
        await member.save();
        organizations.set(member.id, organizationB);
        const registration = await register(member, new Date('2026-06-30T22:00:00.000Z'));
        registration.recordAnswers = new Map([
            [deletedOnRegistration.id, textAnswer(deletedOnRegistration, 'Weg')],
        ]);
        await registration.save();

        const webshop = await new WebshopFactory({ organizationId: organizationB.id }).create();
        webshop.meta.recordCategories = [
            RecordCategory.create({ id: 'webshop-category', records: [keptOnOrder] }),
        ];
        await webshop.save();
        const order = await new OrderFactory({ webshop }).create();
        order.data.recordAnswers = new Map([
            [keptOnOrder.id, textAnswer(keptOnOrder, 'Blijft')],
            [deletedOnOrder.id, textAnswer(deletedOnOrder, 'Weg')],
        ]);
        await order.save();

        await run(january);
        const plan = await getPlan(januaryPeriodStart);
        const memberItems = await getItems(member.id);
        expect(
            memberItems.map((item) => [item.planId, item.action, item.fields?.recordIds]),
        ).toEqual([[plan.id, DataRetentionAction.EraseDeletedAnswers, [deleted.id]]]);
        expect((await getItems(registration.id)).map((item) => item.fields?.recordIds)).toEqual([
            [deletedOnRegistration.id],
        ]);
        const [orderItem] = await getItems(order.id);
        expect(orderItem.action).toBe(DataRetentionAction.EraseDeletedAnswers);
        expect(orderItem.fields?.recordIds).toEqual([deletedOnOrder.id]);
        expect(orderItem.organizationId).toBe(organizationB.id);

        const summary = await DataRetentionPlanService.getSummary(null, january);
        expect(
            summary.planned.find(
                (row) =>
                    row.objectType === DataRetentionObjectType.Member &&
                    row.action === DataRetentionAction.EraseDeletedAnswers,
            )?.count,
        ).toBeGreaterThanOrEqual(1);

        await run(february);
        expect([...(await MemberModel.getByID(member.id))!.details.recordAnswers.keys()]).toEqual([
            kept.id,
        ]);
        expect((await Registration.getByID(registration.id))!.recordAnswers.size).toBe(0);
        expect([...(await Order.getByID(order.id))!.data.recordAnswers.keys()]).toEqual([
            keptOnOrder.id,
        ]);
    });

    test('The term of an organization only applies to its own record categories, also when another organization uses the same id', async () => {
        const recentEnd = new Date('2025-06-30T22:00:00.000Z');
        const questionA = RecordSettings.create({ id: 'question-a', type: RecordType.Text });
        const questionB = RecordSettings.create({ id: 'question-b', type: RecordType.Text });

        const organizationB = await new OrganizationFactory({}).create();
        organizationB.meta.recordsConfiguration.recordCategories = [
            RecordCategory.create({ id: 'shared-category', records: [questionB] }),
        ];
        await organizationB.save();

        // Organization A copies the id of the category of organization B, and sets a short term for it
        const organizationA = await new OrganizationFactory({}).create();
        organizationA.meta.recordsConfiguration.recordCategories = [
            RecordCategory.create({ id: 'shared-category', records: [questionA] }),
        ];
        await organizationA.save();
        await setTerm(getDataRetentionRecordCategoryKey('shared-category'), 1, organizationA.id);

        const createMemberAt = async (organization: Organization, question: RecordSettings) => {
            const member = await new MemberFactory({ organization }).create();
            member.details = MemberDetails.create({
                firstName: 'Vraag',
                lastName: 'Retentie',
                recordAnswers: new Map([[question.id, textAnswer(question, 'Antwoord')]]),
            });
            await member.save();
            organizations.set(member.id, organization);
            await register(member, recentEnd);
            return member;
        };
        const memberA = await createMemberAt(organizationA, questionA);
        const memberB = await createMemberAt(organizationB, questionB);

        await run(january);
        const erased = async (member: Member) =>
            (await getItems(member.id))
                .filter((item) => item.action === DataRetentionAction.EraseData)
                .map((item) => item.fields?.recordIds);
        expect(await erased(memberA)).toEqual([[questionA.id]]);
        expect(await erased(memberB)).toEqual([]);
    });

    test('Documents are deleted after the term of their type, counted from the end of the year of their template', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const organization = await new OrganizationFactory({}).create();
        await setTerm(DataRetentionKey.OtherDocuments, 12, organization.id);

        const createTemplate = async (year: number, type: string) =>
            await new DocumentTemplateFactory({
                groups: [],
                organizationId: organization.id,
                year,
                type,
            }).create();
        const createDocument = async (templateId: string) => {
            const document = new Document();
            document.organizationId = organization.id;
            document.templateId = templateId;
            document.data = DocumentData.create({ name: 'Attest' });
            await document.save();
            return document;
        };

        // Fiscal: 10 years after the end of 2016 is 1 January 2027
        const oldFiscal = await createDocument((await createTemplate(2016, 'fiscal')).id);
        const recentFiscal = await createDocument((await createTemplate(2024, 'fiscal')).id);
        // Other documents: 1 year after the end of 2024, also with a template that is not fiscal
        const other = await createDocument((await createTemplate(2024, 'participation')).id);
        const log = await createAuditLog(AuditLogType.Unknown, new Date(), {
            organizationId: organization.id,
            objectId: oldFiscal.id,
        });

        await run(january);
        expect((await getItems(oldFiscal.id)).map((item) => item.key)).toEqual([
            DataRetentionKey.FiscalDocuments,
        ]);
        expect((await getItems(other.id)).map((item) => item.key)).toEqual([
            DataRetentionKey.OtherDocuments,
        ]);
        expect(await getItems(recentFiscal.id)).toEqual([]);
        expect((await getItems(oldFiscal.id))[0].organizationId).toBe(organization.id);

        await run(february);
        expect(await Document.getByID(oldFiscal.id)).toBeUndefined();
        expect(await Document.getByID(other.id)).toBeUndefined();
        expect(await Document.getByID(recentFiscal.id)).toBeDefined();
        // The audit log lines of a deleted object are deleted with it
        expect(await AuditLog.getByID(log.id)).toBeUndefined();
    });

    test('Emails are deleted with their recipients after their term, counted from when they were sent', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const organization = await new OrganizationFactory({}).create();

        const createEmail = async (sentAt: Date) => {
            const email = new Email();
            email.subject = 'Nieuwsbrief';
            email.status = EmailStatus.Sent;
            email.organizationId = organization.id;
            email.sentAt = sentAt;
            await email.save();
            const recipient = new EmailRecipient();
            recipient.emailId = email.id;
            recipient.email = 'ontvanger@example.com';
            await recipient.save();
            return { email, recipient };
        };
        const old = await createEmail(new Date('2024-06-01T10:00:00.000Z'));
        const recent = await createEmail(new Date('2026-06-01T10:00:00.000Z'));

        await run(january);
        expect((await getItems(old.email.id)).map((item) => item.objectType)).toEqual([
            DataRetentionObjectType.Email,
        ]);
        expect(await getItems(recent.email.id)).toEqual([]);

        await run(february);
        expect(await Email.getByID(old.email.id)).toBeUndefined();
        expect(await EmailRecipient.getByID(old.recipient.id)).toBeUndefined();
        expect(await Email.getByID(recent.email.id)).toBeDefined();
        expect(await EmailRecipient.getByID(recent.recipient.id)).toBeDefined();
    });

    test('Planner names are unique and keep the names that runs store', async () => {
        const names = (await createDataRetentionPlanners()).map((planner) => planner.name);
        expect(names).toEqual([
            'Member',
            'RegistrationInvitation',
            'Order',
            'Document',
            'Email',
            'User',
            'PaymentGroup',
            'AuditLog',
        ]);
    });

    test('A run that stored an unknown planner plans everything again instead of skipping the other planners', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const organization = await new OrganizationFactory({}).create();
        const email = new Email();
        email.subject = 'Nieuwsbrief';
        email.status = EmailStatus.Sent;
        email.organizationId = organization.id;
        email.sentAt = new Date('2024-06-01T10:00:00.000Z');
        await email.save();

        const dataRetentionRun = await DataRetentionRun.getOrCreate(
            TenantContext.currentOrRoot.tenantId,
        );
        dataRetentionRun.phase = DataRetentionRunPhase.Plan;
        dataRetentionRun.periodStart = januaryPeriodStart;
        dataRetentionRun.startedAt = january;
        dataRetentionRun.objectType = 'Removed';
        dataRetentionRun.cursor = 'cursor of the removed planner';
        await dataRetentionRun.save();

        await run(january);
        expect((await getItems(email.id)).map((item) => item.objectType)).toEqual([
            DataRetentionObjectType.Email,
        ]);
    });

    test('Executing items of a plan clears its stored counts, so the summary counts them again', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const organization = await new OrganizationFactory({}).create();
        const email = new Email();
        email.subject = 'Nieuwsbrief';
        email.status = EmailStatus.Sent;
        email.organizationId = organization.id;
        email.sentAt = new Date('2024-06-01T10:00:00.000Z');
        await email.save();

        await run(january);
        const plan = await getOrganizationPlan(organization.id);
        expect(plan.currentCounts?.map((row) => [row.objectType, row.count])).toEqual([
            [DataRetentionObjectType.Email, 1],
        ]);

        const dataRetentionRun = await DataRetentionRun.getOrCreate(
            TenantContext.currentOrRoot.tenantId,
        );
        await DataRetentionPlanRunner.continueRun(dataRetentionRun, {
            now: february,
            deadline: new Date(Date.now() + 60_000),
            maxBatches: 1,
        });
        expect(await Email.getByID(email.id)).toBeUndefined();
        expect((await DataRetentionPlan.getByID(plan.id))!.currentCounts).toBeNull();
    });

    test('The objects of one batch are written to the deletion log in one file', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const organization = await new OrganizationFactory({}).create();
        const emails: Email[] = [];
        for (let i = 0; i < 3; i++) {
            const email = new Email();
            email.subject = 'Nieuwsbrief';
            email.status = EmailStatus.Sent;
            email.organizationId = organization.id;
            email.sentAt = new Date('2024-06-01T10:00:00.000Z');
            await email.save();
            emails.push(email);
        }

        await run(january);
        await run(february);

        const ids = new Set(emails.map((email) => email.id));
        const logged = (await DeletionLogService.getAll()).filter(
            (entry) => entry.type === 'retention-deleted-email' && ids.has(entry.id),
        );
        expect(logged.map((entry) => entry.id).sort()).toEqual(
            emails.map((email) => email.id).sort(),
        );
        expect(new Set(logged.map((entry) => entry.key)).size).toBe(1);
    });

    test('Accounts are deleted after their last sign in, never with administrator permissions or a linked member', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const organization = await new OrganizationFactory({}).create();
        const longAgo = new Date('2023-06-01T10:00:00.000Z');

        const createAccount = async (
            options: ConstructorParameters<typeof UserFactory>[0] = {},
        ) => {
            const user = await new UserFactory(options).create();
            user.lastActiveAt = longAgo;
            await user.save();
            return user;
        };
        const unused = await createAccount();
        const linkedLater = await createAccount();
        const admin = await createAccount({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        });
        const parent = await createAccount();
        const member = await createMember('Kind', new Date('2026-06-30T22:00:00.000Z'));
        await MemberModel.users.link(member, [parent]);

        await run(january);
        const plan = await getPlan(januaryPeriodStart);
        expect((await getItem(plan.id, unused.id))?.objectType).toBe(DataRetentionObjectType.User);
        expect(await getItem(plan.id, linkedLater.id)).not.toBeNull();
        // Kept accounts are not in the plan, not even as held
        expect(await getItems(admin.id)).toEqual([]);
        expect(await getItems(parent.id)).toEqual([]);

        // Linked to a member after the plan was recorded: not deleted anymore
        await MemberModel.users.link(member, [linkedLater]);
        await DataRetentionPlanService.recalculate(plan, january);
        expect((await getItem(plan.id, linkedLater.id))?.cancelReason).toBe(
            DataRetentionCancelReason.Held,
        );

        await run(february);
        expect(await User.getByID(unused.id)).toBeUndefined();
        expect(await User.getByID(linkedLater.id)).toBeDefined();
        expect(await User.getByID(admin.id)).toBeDefined();
        expect(await User.getByID(parent.id)).toBeDefined();
    });

    test('Audit logs are planned per type with the number of lines, and only lines older than the term of their type are deleted', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const organization = await new OrganizationFactory({}).create();
        await setTerm(
            getDataRetentionAuditLogTypeKey(AuditLogType.MemberSecurityCodeUsed),
            60,
            organization.id,
        );

        const old = new Date('2024-06-01T10:00:00.000Z');
        const level = { organizationId: organization.id };
        const oldLines = [
            await createAuditLog(AuditLogType.GroupEdited, old, level),
            await createAuditLog(AuditLogType.GroupEdited, old, level),
        ];
        const recent = await createAuditLog(
            AuditLogType.GroupEdited,
            new Date('2026-06-01T10:00:00.000Z'),
            level,
        );
        const longer = await createAuditLog(AuditLogType.MemberSecurityCodeUsed, old, level);
        const fixed = await createAuditLog(AuditLogType.DataRetentionPolicyChanged, old, level);

        await run(january);
        const plan = await getOrganizationPlan(organization.id);
        const summary = await DataRetentionPlanService.getSummary(organization.id);
        const key = getDataRetentionAuditLogTypeKey(AuditLogType.GroupEdited);
        expect(
            summary.planned.filter((row) => row.objectType === DataRetentionObjectType.AuditLog),
        ).toEqual([
            expect.objectContaining({
                key,
                count: 2,
                before: new Date('2025-01-31T23:00:00.000Z'),
            }),
        ]);

        await run(february);
        for (const line of oldLines) {
            expect(await AuditLog.getByID(line.id)).toBeUndefined();
        }
        expect(await AuditLog.getByID(recent.id)).toBeDefined();
        expect(await AuditLog.getByID(longer.id)).toBeDefined();
        expect(await AuditLog.getByID(fixed.id)).toBeDefined();

        const executed = await DataRetentionPlan.getByID(plan.id);
        expect(executed!.executedCounts!.find((row) => row.key === key)?.count).toBe(2);
    });

    test('Deleting audit logs stops at the deadline and the next call continues with the same item', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const organization = await new OrganizationFactory({}).create();
        const old = new Date('2024-06-01T10:00:00.000Z');
        // One more than a delete batch
        const lines: AuditLog[] = [];
        for (let i = 0; i < 1001; i++) {
            lines.push(
                await createAuditLog(AuditLogType.GroupEdited, old, {
                    organizationId: organization.id,
                }),
            );
        }

        await run(january);
        const plan = await getOrganizationPlan(organization.id);
        const item = await DataRetentionPlannedItem.select()
            .where('planId', plan.id)
            .where('objectType', DataRetentionObjectType.AuditLog)
            .first(true);

        // Every call deletes one batch before it notices the deadline passed
        const execute = DataRetentionAuditLogPlanner.prototype.execute;
        const spy = vi
            .spyOn(DataRetentionAuditLogPlanner.prototype, 'execute')
            .mockImplementation(function (this: DataRetentionAuditLogPlanner, plannedItem, fields) {
                return execute.call(this, plannedItem, fields, { deadline: new Date(0) });
            });
        const dataRetentionRun = await DataRetentionRun.getOrCreate(
            TenantContext.currentOrRoot.tenantId,
        );
        expect(
            await DataRetentionPlanRunner.continueRun(dataRetentionRun, {
                now: february,
                deadline: new Date(Date.now() + 60_000),
                maxBatches: 1,
            }),
        ).toBe(false);

        expect(
            await AuditLog.select()
                .where('organizationId', organization.id)
                .where('type', AuditLogType.GroupEdited)
                .count(),
        ).toBe(1);
        expect((await DataRetentionPlannedItem.getByID(item.id))!.executedAt).toBeNull();

        await run(february);
        spy.mockRestore();

        expect(
            await AuditLog.select()
                .where('organizationId', organization.id)
                .where('type', AuditLogType.GroupEdited)
                .count(),
        ).toBe(0);
        const key = getDataRetentionAuditLogTypeKey(AuditLogType.GroupEdited);
        expect(
            (await DataRetentionPlan.getByID(plan.id))!.executedCounts!.find(
                (row) => row.key === key,
            )?.count,
        ).toBe(1001);
    });

    test('Planning an object again only replaces its own items, not items of another type with the same id', async () => {
        await setFlags(['data-retention']);
        const organization = await new OrganizationFactory({}).create();
        await createAuditLog(AuditLogType.GroupEdited, new Date('2024-06-01T10:00:00.000Z'), {
            organizationId: organization.id,
        });

        // The audit log is planned with the organization as objectId
        const plan = new DataRetentionPlan();
        plan.tenantId = TenantContext.currentOrRoot.tenantId;
        plan.organizationId = organization.id;
        plan.periodStart = januaryPeriodStart;
        plan.executeAt = new Date('2027-01-31T23:00:00.000Z');
        await plan.save();
        const other = new DataRetentionPlannedItem();
        other.planId = plan.id;
        other.organizationId = organization.id;
        other.objectType = DataRetentionObjectType.Member;
        other.objectId = organization.id;
        other.action = DataRetentionAction.Anonymize;
        await other.save();

        await run(january);

        expect(await DataRetentionPlannedItem.getByID(other.id)).toBeDefined();
        const auditLogItems = await DataRetentionPlannedItem.select()
            .where('planId', plan.id)
            .where('objectType', DataRetentionObjectType.AuditLog)
            .fetch();
        expect(auditLogItems).toHaveLength(1);
    });

    test('Linked payments, balance items and invoices are deleted together after the term of every part', async () => {
        await setFlags(['data-retention', 'data-retention-execute', 'data-retention-payments']);
        const organization = await new OrganizationFactory({}).create();
        await setTerm(DataRetentionKey.Payments, 12, organization.id);
        const member = await new MemberFactory({ organization }).create();

        const old = new Date('2025-01-10T10:00:00.000Z');
        const recent = new Date('2026-11-10T10:00:00.000Z');
        const settings = OrganizationInvoiceSettings.create({
            resetMonth: null,
            prefixYear: false,
            fixedPrefix: 'F',
        });

        // Paid and invoiced: deleted with its invoice, the payout line stays
        const paidItem = await createBalanceItem(organization.id, old, { memberId: member.id });
        const invoice = await createInvoiceFor(
            [paidItem],
            InvoiceCounter.formatNumber(settings, 7, old),
            old,
        );
        const payment = await createPaymentFor([paidItem], old, { invoiceId: invoice.id });
        const settlement = new Settlement();
        settlement.provider = PaymentProvider.Mollie;
        settlement.externalId = 'stl_retention';
        settlement.organizationId = organization.id;
        settlement.settledAt = old;
        await settlement.save();
        const line = new PaymentSettlement();
        line.settlementId = settlement.id;
        line.paymentId = payment.id;
        line.organizationId = organization.id;
        line.amount = 10_00;
        line.externalId = 'tr_retention';
        line.occurredAt = old;
        await line.save();
        const paymentLog = await createAuditLog(AuditLogType.PaymentEdited, recent, {
            organizationId: organization.id,
            objectId: payment.id,
        });

        // Never paid: deleted too
        const openItem = await createBalanceItem(organization.id, old, { memberId: member.id });

        // One payment also pays a recent balance item: the whole group stays
        const keptOld = await createBalanceItem(organization.id, old);
        const keptRecent = await createBalanceItem(organization.id, recent);
        const keptPayment = await createPaymentFor([keptOld, keptRecent], old);

        // Planned, but linked to a recent balance item before the execution: not deleted
        const growsItem = await createBalanceItem(organization.id, old);
        const growsPayment = await createPaymentFor([growsItem], old);

        await CachedBalance.updateForMembers(organization.id, [member.id]);
        expect(
            (await CachedBalance.getForObjects([member.id], organization.id))[0].amountOpen,
        ).toBe(10_00);

        await run(january);
        const plan = await getOrganizationPlan(organization.id);
        const items = await getPaymentGroupItems(plan.id);
        expect(items.map((item) => item.objectId).sort()).toEqual(
            [growsItem.id, openItem.id, paidItem.id].sort(),
        );
        const paidGroup = items.find((item) => item.objectId === paidItem.id)!;
        expect(paidGroup.objectCount).toBe(2);
        expect(paidGroup.fields?.invoiceIds).toEqual([invoice.id]);

        const summary = await DataRetentionPlanService.getSummary(organization.id);
        expect(
            summary.planned.find((row) => row.objectType === DataRetentionObjectType.PaymentGroup)
                ?.count,
        ).toBe(5);

        // keptOld is due by itself, but stays with keptRecent: the plan keeps that number for the developers
        const keptChained = plan.statistics?.find(
            (row) => row.metric === DataRetentionPlanStatisticMetric.KeptChained,
        );
        expect(keptChained?.count).toBe(1);
        expect(keptChained?.maxSize).toBe(3);

        const newItem = await createBalanceItem(organization.id, recent);
        const link = new BalanceItemPayment();
        link.organizationId = organization.id;
        link.balanceItemId = newItem.id;
        link.paymentId = growsPayment.id;
        link.price = 0;
        await link.save();

        await run(february);
        await BalanceItemService.flushAll();

        expect(await BalanceItem.getByID(paidItem.id)).toBeUndefined();
        expect(await Payment.getByID(payment.id)).toBeUndefined();
        expect(await Invoice.getByID(invoice.id)).toBeUndefined();
        expect(await BalanceItem.getByID(openItem.id)).toBeUndefined();
        expect(await AuditLog.getByID(paymentLog.id)).toBeUndefined();

        const keptLine = await PaymentSettlement.getByID(line.id);
        expect(keptLine?.paymentId).toBeNull();
        expect(keptLine?.amount).toBe(10_00);
        expect(await Settlement.getByID(settlement.id)).toBeDefined();

        expect(await BalanceItem.getByID(keptOld.id)).toBeDefined();
        expect(await Payment.getByID(keptPayment.id)).toBeDefined();
        expect(await BalanceItem.getByID(growsItem.id)).toBeDefined();
        expect(await Payment.getByID(growsPayment.id)).toBeDefined();
        expect(
            (await DataRetentionPlan.getByID(plan.id))!.executedCounts!.find(
                (row) => row.objectType === DataRetentionObjectType.PaymentGroup,
            )?.count,
        ).toBe(3);

        expect(
            (await CachedBalance.getForObjects([member.id], organization.id))[0]?.amountOpen ?? 0,
        ).toBe(0);

        // The numbering continues after the last deleted invoice, also without any invoice left
        expect(
            (
                await InvoiceNumberCounter.select()
                    .where('organizationId', organization.id)
                    .first(true)
            ).number,
        ).toBe(invoice.number);
        const next = new Invoice();
        next.organizationId = organization.id;
        await InvoiceCounter.assignNextNumber(next, settings);
        expect(next.number).toBe(InvoiceCounter.formatNumber(settings, 8, new Date()));
    });

    test('A payment linked to a planned group after it was checked again keeps the group', async () => {
        await setFlags(['data-retention', 'data-retention-execute', 'data-retention-payments']);
        const organization = await new OrganizationFactory({}).create();
        await setTerm(DataRetentionKey.Payments, 12, organization.id);
        const old = new Date('2025-01-10T10:00:00.000Z');
        const item = await createBalanceItem(organization.id, old);

        await run(january);
        const plan = await getOrganizationPlan(organization.id);
        const [planned] = await getPaymentGroupItems(plan.id);
        expect(planned.objectId).toBe(item.id);

        // The balance item is paid between checking the plan again and deleting the group
        let payment: Payment | null = null;
        const evaluate = DataRetentionPaymentPlanner.prototype.evaluate;
        const spy = vi
            .spyOn(DataRetentionPaymentPlanner.prototype, 'evaluate')
            .mockImplementation(async function (this: DataRetentionPaymentPlanner, ...args) {
                const decisions = await evaluate.apply(this, args);
                payment ??= await createPaymentFor([item], new Date());
                return decisions;
            });
        try {
            await run(february);
        } finally {
            spy.mockRestore();
        }
        await BalanceItemService.flushAll();

        expect(await BalanceItem.getByID(item.id)).toBeDefined();
        expect(await Payment.getByID(payment!.id)).toBeDefined();
        expect(await BalanceItemPayment.select().where('paymentId', payment!.id).count()).toBe(1);
        const executedCounts = (await DataRetentionPlan.getByID(plan.id))!.executedCounts!;
        expect(
            executedCounts.find((row) => row.objectType === DataRetentionObjectType.PaymentGroup),
        ).toBeUndefined();
    });

    test('A planned payment group that grew past the size limit is cancelled because of a more recent part', async () => {
        await setFlags(['data-retention', 'data-retention-payments']);
        const organization = await new OrganizationFactory({}).create();
        await setTerm(DataRetentionKey.Payments, 12, organization.id);
        const old = new Date('2025-01-10T10:00:00.000Z');
        const item = await createBalanceItem(organization.id, old);
        const payment = await createPaymentFor([item], old);

        await run(january);
        const plan = await getOrganizationPlan(organization.id);
        const [planned] = await getPaymentGroupItems(plan.id);
        expect(planned.objectId).toBe(item.id);

        const newItem = await createBalanceItem(
            organization.id,
            new Date('2026-12-20T10:00:00.000Z'),
        );
        const link = new BalanceItemPayment();
        link.organizationId = organization.id;
        link.balanceItemId = newItem.id;
        link.paymentId = payment.id;
        link.price = 0;
        await link.save();

        // The planned item and payment fill the limit, so the new balance item is not loaded anymore
        const maxSize = DataRetentionPaymentGroupLoader.maxSize;
        DataRetentionPaymentGroupLoader.maxSize = 2;
        try {
            await DataRetentionPlanService.recalculate(plan, new Date('2027-01-10T10:00:00.000Z'));
        } finally {
            DataRetentionPaymentGroupLoader.maxSize = maxSize;
        }

        const cancelled = await DataRetentionPlannedItem.getByID(planned.id);
        expect(cancelled?.cancelReason).toBe(DataRetentionCancelReason.LaterStart);
    });

    test('The size limit of payment groups counts per group, not for all groups of a batch together', async () => {
        await setFlags(['data-retention', 'data-retention-payments']);
        const organization = await new OrganizationFactory({}).create();
        await setTerm(DataRetentionKey.Payments, 12, organization.id);
        const old = new Date('2025-01-10T10:00:00.000Z');
        const items: BalanceItem[] = [];
        for (let i = 0; i < 3; i++) {
            const item = await createBalanceItem(organization.id, old);
            await createPaymentFor([item], old);
            items.push(item);
        }

        const maxSize = DataRetentionPaymentGroupLoader.maxSize;
        DataRetentionPaymentGroupLoader.maxSize = 2;
        try {
            await run(january);
        } finally {
            DataRetentionPaymentGroupLoader.maxSize = maxSize;
        }

        const plan = await getOrganizationPlan(organization.id);
        const planned = await getPaymentGroupItems(plan.id);
        expect(planned.map((item) => item.objectId).sort()).toEqual(
            items.map((item) => item.id).sort(),
        );
    });

    test('A payment group with parts in several batches is loaded once per call', async () => {
        await setFlags(['data-retention', 'data-retention-payments']);
        const organization = await new OrganizationFactory({}).create();
        await setTerm(DataRetentionKey.Payments, 12, organization.id);
        const old = new Date('2025-01-10T10:00:00.000Z');
        const first = await createBalanceItem(organization.id, old);
        const second = await createBalanceItem(organization.id, old);
        const payment = await createPaymentFor([first, second], old);

        const spy = vi.spyOn(DataRetentionPaymentGroupLoader, 'load');
        const dataRetentionRun = await DataRetentionRun.getOrCreate(
            TenantContext.currentOrRoot.tenantId,
        );
        expect(
            await DataRetentionPlanRunner.continueRun(dataRetentionRun, {
                now: january,
                deadline: new Date(Date.now() + 60_000),
                batchSize: 1,
            }),
        ).toBe(true);
        const seeded = spy.mock.calls.flatMap(([seeds]) => seeds.balanceItemIds ?? []);
        spy.mockRestore();

        expect(seeded.filter((id) => id === first.id || id === second.id)).toHaveLength(1);
        const plan = await getOrganizationPlan(organization.id);
        const [planned] = await getPaymentGroupItems(plan.id);
        expect(planned).toBeDefined();

        // The balance items and payments of the group, for the filters of their tables
        const parts = await SQL.select(SQL.column('objectId'))
            .from(DataRetentionPlannedItem.partsTable)
            .where('plannedItemId', planned.id)
            .fetch();
        expect(
            parts.map((row) => row[DataRetentionPlannedItem.partsTable].objectId).sort(),
        ).toEqual([first.id, second.id, payment.id].sort());
    });

    test('Without the payments flag, payment groups are only counted', async () => {
        await setFlags(['data-retention', 'data-retention-execute']);
        const organization = await new OrganizationFactory({}).create();
        await setTerm(DataRetentionKey.Payments, 12, organization.id);
        const item = await createBalanceItem(organization.id, new Date('2025-01-10T10:00:00.000Z'));

        const sentBefore = await EmailMocker.transactional.getSucceededCount();
        await run(january);

        expect(
            await DataRetentionPlannedItem.select()
                .where('objectType', DataRetentionObjectType.PaymentGroup)
                .fetch(),
        ).toEqual([]);
        const emails = (await EmailMocker.transactional.getSucceededEmails()).slice(sentBefore);
        const report = emails.find((e) => e.subject === 'Telling bewaartermijnen van betalingen');
        expect(report?.text).toContain('Betalingen en aanrekeningen: 1');

        // The plan only has statistics: it is not recorded, so nobody sees it and nothing is logged
        const plan = await getOrganizationPlan(organization.id);
        expect(plan.recordedAt).toBeNull();
        expect(plan.statistics).toEqual([
            expect.objectContaining({
                metric: DataRetentionPlanStatisticMetric.Counted,
                count: 1,
                maxSize: 1,
            }),
        ]);
        expect((await DataRetentionPlanService.getSummary(organization.id)).id).toBeNull();
        expect(
            await AuditLog.select()
                .where('type', AuditLogType.DataRetentionPlanRecorded)
                .where('objectId', plan.id)
                .first(false),
        ).toBeNull();

        await run(february);
        expect(await BalanceItem.getByID(item.id)).toBeDefined();
    });

    test('What an organization pays the platform follows the longest term, in the plan of the platform', async () => {
        await setFlags(['data-retention', 'data-retention-payments']);
        const membershipOrganization = await new OrganizationFactory({}).create();
        const organization = await new OrganizationFactory({}).create();
        const platform = await Platform.getForEditing();
        const previousMembershipOrganizationId = platform.membershipOrganizationId;
        platform.membershipOrganizationId = membershipOrganization.id;
        await platform.save();

        try {
            await setTerm(DataRetentionKey.Payments, 12, null);
            const old = new Date('2025-01-10T10:00:00.000Z');
            const item = await createBalanceItem(membershipOrganization.id, old, {
                payingOrganizationId: organization.id,
            });
            await createPaymentFor([item], old);

            // The organization keeps its payments for 10 years
            await run(january);
            expect(
                await DataRetentionPlannedItem.select().where('objectId', item.id).fetch(),
            ).toEqual([]);

            await DataRetentionRun.delete();
            await DataRetentionPlan.delete();
            await setTerm(DataRetentionKey.Payments, 12, organization.id);
            await run(january);
            const plan = await getPlan(januaryPeriodStart);
            const planned = await getPaymentGroupItems(plan.id);
            expect(planned.map((p) => p.objectId)).toEqual([item.id]);
            expect(planned[0].organizationId).toBeNull();
        } finally {
            platform.membershipOrganizationId = previousMembershipOrganizationId;
            await platform.save();
        }
    });

    test('In userMode organization, a working year that is not locked holds nothing', async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        await setFlags(['data-retention']);
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.featureFlags = ['data-retention'];
        await organization.save();
        const member = await new MemberFactory({ organization }).create();
        organizations.set(member.id, organization);
        await register(member, lastRegistrationEnd, { locked: false });

        await run(january);
        const item = await getItem((await getOrganizationPlan(organization.id)).id, member.id);
        expect(item?.action).toBe(DataRetentionAction.Anonymize);
        expect(item?.heldBy ?? []).toEqual([]);
    });

    test('In userMode organization, what Stamhoofd itself charges or collects is never planned', async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        await setFlags(['data-retention', 'data-retention-payments']);
        const stamhoofd = await new OrganizationFactory({}).create();
        const organization = await new OrganizationFactory({}).create();
        for (const o of [stamhoofd, organization]) {
            o.privateMeta.featureFlags = ['data-retention'];
            await o.save();
        }
        const platform = await Platform.getForEditing();
        const previousMembershipOrganizationId = platform.membershipOrganizationId;
        platform.membershipOrganizationId = stamhoofd.id;
        await platform.save();

        try {
            await setTerm(DataRetentionKey.Payments, 12, organization.id);
            await setTerm(DataRetentionKey.Payments, 12, stamhoofd.id);
            const old = new Date('2025-01-10T10:00:00.000Z');
            const fee = await createBalanceItem(stamhoofd.id, old, {
                payingOrganizationId: organization.id,
            });
            await createPaymentFor([fee], old);
            const own = await createBalanceItem(organization.id, old);

            await run(january);
            expect(
                await DataRetentionPlannedItem.select().where('objectId', fee.id).fetch(),
            ).toEqual([]);
            const plan = await getOrganizationPlan(organization.id);
            expect((await getPaymentGroupItems(plan.id)).map((p) => p.objectId)).toContain(own.id);
        } finally {
            platform.membershipOrganizationId = previousMembershipOrganizationId;
            await platform.save();
        }
    });
});
