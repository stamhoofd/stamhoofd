import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Token } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    DataRetentionPlan,
    DataRetentionPlannedItem,
    DataRetentionRun,
    DataRetentionRunPhase,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    Payment,
    Platform,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import type { DataRetentionPlanStatus, DataRetentionPlanSummary } from '@stamhoofd/structures';
import {
    DataRetentionAction,
    DataRetentionCancelReason,
    DataRetentionHoldReason,
    DataRetentionObjectType,
    DataRetentionPlannedFields,
    getDataRetentionPeriod,
    LimitedFilteredRequest,
    PaymentMethod,
    PaymentStatus,
    Permissions,
    Version,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { vi } from 'vitest';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { testServer } from '../../../../tests/helpers/TestServer.js';
import { TenantContext } from '../../../helpers/TenantContext.js';
import { addDataRetentionPlannedItemParts } from '../../../services/data-retention/DataRetentionPlannedItemParts.js';
import { DataRetentionPlanService } from '../../../services/data-retention/DataRetentionPlanService.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetBalanceItemsEndpoint } from '../../organization/dashboard/balance-items/GetBalanceItemsEndpoint.js';
import { GetPaymentsEndpoint } from '../../organization/dashboard/payments/GetPaymentsEndpoint.js';
import { GetMembersEndpoint } from '../members/GetMembersEndpoint.js';
import { GetDataRetentionPlanEndpoint } from './GetDataRetentionPlanEndpoint.js';
import { GetDataRetentionPlanStatusEndpoint } from './GetDataRetentionPlanStatusEndpoint.js';
import { PostDataRetentionPlanRecalculateEndpoint } from './PostDataRetentionPlanRecalculateEndpoint.js';

const getEndpoint = new GetDataRetentionPlanEndpoint();
const statusEndpoint = new GetDataRetentionPlanStatusEndpoint();
const recalculateEndpoint = new PostDataRetentionPlanRecalculateEndpoint();
const membersEndpoint = new GetMembersEndpoint();
const balanceItemsEndpoint = new GetBalanceItemsEndpoint();
const paymentsEndpoint = new GetPaymentsEndpoint();

async function call(
    endpoint: Endpoint<any, any, any, any>,
    method: 'GET' | 'POST',
    path: string,
    token: Token,
    host = STAMHOOFD.domains.api,
) {
    const request = Request.buildJson(method, `/v${Version}${path}`, host);
    request.headers.authorization = 'Bearer ' + token.accessToken;
    return (
        (await testServer.test(endpoint, request)) as unknown as {
            body: DataRetentionPlanSummary & DataRetentionPlanStatus;
        }
    ).body;
}

async function initPlatformAdmin() {
    const platform = await Platform.getForEditing();
    platform.config.featureFlags = ['data-retention'];
    await platform.save();

    const admin = await new UserFactory({
        globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();
    return await SessionService.createSession(admin, { authenticatedAt: new Date() });
}

async function createPlan() {
    const plan = new DataRetentionPlan();
    plan.tenantId = TenantContext.currentOrRoot.tenantId;
    plan.periodStart = getDataRetentionPeriod(new Date()).start;
    plan.executeAt = getDataRetentionPeriod(new Date()).end;
    plan.recordedAt = new Date();
    await plan.save();
    return plan;
}

async function addItem(
    planId: string,
    memberId: string,
    options: Partial<Pick<DataRetentionPlannedItem, 'heldBy' | 'cancelReason' | 'key'>> = {},
) {
    const item = new DataRetentionPlannedItem();
    item.planId = planId;
    item.objectType = DataRetentionObjectType.Member;
    item.objectId = memberId;
    item.action = DataRetentionAction.Anonymize;
    item.key = options.key === undefined ? 'members' : options.key;
    item.termMonths = 60;
    item.startAt = new Date('2021-01-01');
    item.heldBy = options.heldBy ?? null;
    if (options.cancelReason) {
        item.cancelReason = options.cancelReason;
        item.cancelledAt = new Date();
    }
    await item.save();
    return item;
}

describe('Endpoint.DataRetentionPlan', () => {
    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        await DataRetentionPlan.delete();
        await DataRetentionRun.delete();
    });

    test('Without a plan, returns when the next plan runs', async () => {
        const token = await initPlatformAdmin();
        const summary = await call(getEndpoint, 'GET', '/data-retention/plan', token);
        expect(summary.id).toBeNull();
        expect(summary.executeAt).toEqual(getDataRetentionPeriod(new Date()).end);
        expect(summary.planned).toEqual([]);
        expect(summary.planning).toBe(false);
    });

    test('Without a recorded plan, says the plan is being made while a run is in progress', async () => {
        const token = await initPlatformAdmin();
        const run = await DataRetentionRun.getOrCreate(TenantContext.currentOrRoot.tenantId);
        run.phase = DataRetentionRunPhase.Plan;
        await run.save();

        const summary = await call(getEndpoint, 'GET', '/data-retention/plan', token);
        expect(summary.id).toBeNull();
        expect(summary.planning).toBe(true);
    });

    test('A recorded plan is shown while the next run is in progress', async () => {
        const token = await initPlatformAdmin();
        const plan = await createPlan();
        const run = await DataRetentionRun.getOrCreate(TenantContext.currentOrRoot.tenantId);
        run.phase = DataRetentionRunPhase.Execute;
        await run.save();

        const summary = await call(getEndpoint, 'GET', '/data-retention/plan', token);
        expect(summary.id).toBe(plan.id);
        expect(summary.planning).toBe(false);
    });

    test('Returns counts per row, reason to cancel and reason to keep', async () => {
        const token = await initPlatformAdmin();
        const plan = await createPlan();
        const organization = await new OrganizationFactory({}).create();
        const members = await Promise.all(
            [1, 2, 3, 4].map(() => new MemberFactory({ organization }).create()),
        );
        await addItem(plan.id, members[0].id);
        await addItem(plan.id, members[1].id);
        await addItem(plan.id, members[2].id, {
            cancelReason: DataRetentionCancelReason.TermExtended,
        });
        await addItem(plan.id, members[3].id, { heldBy: [DataRetentionHoldReason.OpenBalance] });

        const summary = await call(getEndpoint, 'GET', '/data-retention/plan', token);
        expect(summary.id).toBe(plan.id);
        expect(summary.planned.map((row) => [row.action, row.count])).toEqual([
            [DataRetentionAction.Anonymize, 2],
        ]);
        expect(summary.cancelled.map((row) => [row.reason, row.count])).toEqual([
            [DataRetentionCancelReason.TermExtended, 1],
        ]);
        expect(summary.held.map((row) => [row.reason, row.count])).toEqual([
            [DataRetentionHoldReason.OpenBalance, 1],
        ]);

        // The detail uses the members table, filtered on the row of the plan
        const request = Request.get({
            path: '/members',
            host: STAMHOOFD.domains.api,
            query: new LimitedFilteredRequest({
                filter: {
                    dataRetentionPlannedItems: {
                        $elemMatch: {
                            planId: plan.id,
                            action: DataRetentionAction.Anonymize,
                            key: 'members',
                            heldBy: null,
                            cancelReason: null,
                        },
                    },
                },
                limit: 10,
            }),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        const response = await testServer.test(membersEndpoint, request);
        expect(response.body.results.members.map((m) => m.id).sort()).toEqual(
            [members[0].id, members[1].id].sort(),
        );
    });

    test('The row of anonymizing members also lists the members without registrations that are anonymized', async () => {
        const token = await initPlatformAdmin();
        const plan = await createPlan();
        const organization = await new OrganizationFactory({}).create();
        const members = await Promise.all(
            [1, 2, 3].map(() => new MemberFactory({ organization }).create()),
        );
        await addItem(plan.id, members[0].id);
        await addItem(plan.id, members[1].id, { key: null });
        // Another row of the plan
        const deleted = await addItem(plan.id, members[2].id, { key: null });
        deleted.action = DataRetentionAction.DeleteUnregistered;
        await deleted.save();

        // The filter of DataRetentionPlanView for the combined row
        const request = Request.get({
            path: '/members',
            host: STAMHOOFD.domains.api,
            query: new LimitedFilteredRequest({
                filter: {
                    dataRetentionPlannedItems: {
                        $elemMatch: {
                            planId: plan.id,
                            action: DataRetentionAction.Anonymize,
                            $or: [{ key: null }, { key: 'members' }],
                            heldBy: null,
                            cancelReason: null,
                        },
                    },
                },
                limit: 10,
            }),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        const response = await testServer.test(membersEndpoint, request);
        expect(response.body.results.members.map((m) => m.id).sort()).toEqual(
            [members[0].id, members[1].id].sort(),
        );
    });

    test('Organization administrators cannot filter on the plan of the platform', async () => {
        await initPlatformAdmin();
        const platformPlan = await createPlan();
        const organization = await new OrganizationFactory({}).create();
        const organizationPlan = await createPlan();
        organizationPlan.organizationId = organization.id;
        await organizationPlan.save();

        const group = await new GroupFactory({ organization }).create();
        const [heldMember, member] = await Promise.all(
            [1, 2].map(async () => {
                const m = await new MemberFactory({ organization }).create();
                await new RegistrationFactory({ member: m, group }).create();
                return m;
            }),
        );
        await addItem(platformPlan.id, heldMember.id, {
            heldBy: [DataRetentionHoldReason.OpenBalance],
        });
        await addItem(organizationPlan.id, member.id);

        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin, { authenticatedAt: new Date() });

        const filterOnPlan = async (planId: string) => {
            const request = Request.get({
                path: '/members',
                host: organization.getApiHost(),
                query: new LimitedFilteredRequest({
                    filter: { dataRetentionPlannedItems: { $elemMatch: { planId } } },
                    limit: 10,
                }),
                headers: { authorization: 'Bearer ' + token.accessToken },
            });
            const response = await testServer.test(membersEndpoint, request);
            return response.body.results.members.map((m) => m.id);
        };

        expect(await filterOnPlan(platformPlan.id)).toEqual([]);
        expect(await filterOnPlan(organizationPlan.id)).toEqual([member.id]);
    });

    test('The balance items of a planned payment group are shown in the balance items table', async () => {
        const token = await initPlatformAdmin();
        const plan = await createPlan();
        const organization = await new OrganizationFactory({}).create();
        const [first, second, other] = await Promise.all(
            [1, 2, 3].map(() =>
                new BalanceItemFactory({
                    organizationId: organization.id,
                    amount: 1,
                    unitPrice: 10_00,
                }).create(),
            ),
        );

        const item = new DataRetentionPlannedItem();
        item.planId = plan.id;
        item.organizationId = organization.id;
        item.objectType = DataRetentionObjectType.PaymentGroup;
        item.objectId = [first.id, second.id].sort()[0];
        item.action = DataRetentionAction.Delete;
        item.key = 'payments';
        item.fields = DataRetentionPlannedFields.create({ balanceItemIds: [first.id, second.id] });
        item.objectCount = 2;
        await item.save();
        await addDataRetentionPlannedItemParts([item]);

        const request = Request.get({
            path: '/balance-items',
            host: organization.getApiHost(),
            query: new LimitedFilteredRequest({
                filter: {
                    dataRetentionPlannedItems: {
                        $elemMatch: {
                            planId: plan.id,
                            action: DataRetentionAction.Delete,
                            key: 'payments',
                            heldBy: null,
                            cancelReason: null,
                        },
                    },
                },
                limit: 10,
            }),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        const response = await testServer.test(balanceItemsEndpoint, request);
        const ids = response.body.results.map((b) => b.id);
        expect(ids.sort()).toEqual([first.id, second.id].sort());
        expect(ids).not.toContain(other.id);
    });

    test('The payments of a planned payment group are shown in the payments table', async () => {
        const token = await initPlatformAdmin();
        const plan = await createPlan();
        const organization = await new OrganizationFactory({}).create();
        const [first, second, other] = await Promise.all(
            [1, 2, 3].map(async () => {
                const payment = new Payment();
                payment.organizationId = organization.id;
                payment.method = PaymentMethod.Transfer;
                payment.status = PaymentStatus.Succeeded;
                payment.price = 10_00;
                await payment.save();
                return payment;
            }),
        );

        const item = new DataRetentionPlannedItem();
        item.planId = plan.id;
        item.organizationId = organization.id;
        item.objectType = DataRetentionObjectType.PaymentGroup;
        item.objectId = [first.id, second.id].sort()[0];
        item.action = DataRetentionAction.Delete;
        item.key = 'payments';
        item.fields = DataRetentionPlannedFields.create({ paymentIds: [first.id, second.id] });
        item.objectCount = 2;
        await item.save();
        await addDataRetentionPlannedItemParts([item]);

        const request = Request.get({
            path: '/payments',
            host: organization.getApiHost(),
            query: new LimitedFilteredRequest({
                filter: {
                    dataRetentionPlannedItems: {
                        $elemMatch: {
                            planId: plan.id,
                            action: DataRetentionAction.Delete,
                            key: 'payments',
                            heldBy: null,
                            cancelReason: null,
                        },
                    },
                },
                limit: 10,
            }),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        const response = await testServer.test(paymentsEndpoint, request);
        const ids = response.body.results.map((p) => p.id);
        expect(ids.sort()).toEqual([first.id, second.id].sort());
        expect(ids).not.toContain(other.id);
    });

    test('The counts are stored with the plan, and only counted again after they were cleared', async () => {
        const token = await initPlatformAdmin();
        const plan = await createPlan();
        const organization = await new OrganizationFactory({}).create();
        const members = await Promise.all(
            [1, 2].map(() => new MemberFactory({ organization }).create()),
        );
        await addItem(plan.id, members[0].id);

        const countSummary = vi.spyOn(DataRetentionPlanService, 'countSummary');
        try {
            await call(getEndpoint, 'GET', '/data-retention/plan', token);
            await addItem(plan.id, members[1].id);
            const stored = await call(getEndpoint, 'GET', '/data-retention/plan', token);
            expect(countSummary).toHaveBeenCalledTimes(1);
            expect(stored.planned.map((row) => row.count)).toEqual([1]);

            await DataRetentionPlanService.clearSummaryCounts(plan.id);
            const counted = await call(getEndpoint, 'GET', '/data-retention/plan', token);
            expect(countSummary).toHaveBeenCalledTimes(2);
            expect(counted.planned.map((row) => row.count)).toEqual([2]);
        } finally {
            countSummary.mockRestore();
        }
    });

    test('Recalculating runs in the background and sets when the plan was last checked', async () => {
        const token = await initPlatformAdmin();
        await createPlan();

        // Keeps the recalculation running until the status was checked
        let release!: () => void;
        const released = new Promise<void>((resolve) => {
            release = resolve;
        });
        const recalculate = DataRetentionPlanService.recalculate.bind(DataRetentionPlanService);
        const spy = vi
            .spyOn(DataRetentionPlanService, 'recalculate')
            .mockImplementation(async (plan, now) => {
                await released;
                await recalculate(plan, now);
            });

        const summary = await call(
            recalculateEndpoint,
            'POST',
            '/data-retention/plan/recalculate',
            token,
        );
        expect(summary.recalculating).toBe(true);
        expect(summary.recalculatedAt).toBeNull();
        expect(
            (await call(statusEndpoint, 'GET', '/data-retention/plan/status', token)).recalculating,
        ).toBe(true);

        release();
        await QueueHandler.awaitAll();
        spy.mockRestore();

        expect(
            (await call(statusEndpoint, 'GET', '/data-retention/plan/status', token)).recalculating,
        ).toBe(false);
        const after = await call(getEndpoint, 'GET', '/data-retention/plan', token);
        expect(after.recalculating).toBe(false);
        expect(after.recalculatedAt).not.toBeNull();
    });

    test('Recalculating again while a recalculation is running does not start another one', async () => {
        const plan = await createPlan();
        const spy = vi.spyOn(DataRetentionPlanService, 'recalculate');
        try {
            await Promise.all([
                DataRetentionPlanService.startRecalculate(plan),
                DataRetentionPlanService.startRecalculate(plan),
            ]);
            await QueueHandler.awaitAll();
            expect(spy).toHaveBeenCalledTimes(1);
        } finally {
            spy.mockRestore();
        }
        expect((await DataRetentionPlan.getByID(plan.id))!.recalculationStartedAt).toBeNull();
    });

    test('A recalculation started on another server is reported as running, until it is an hour old', async () => {
        const token = await initPlatformAdmin();
        const plan = await createPlan();
        plan.recalculationStartedAt = new Date(Date.now() - 50 * 60 * 1000);
        await plan.save();

        expect(
            (await call(statusEndpoint, 'GET', '/data-retention/plan/status', token)).recalculating,
        ).toBe(true);

        // This server does not start a second one
        const spy = vi.spyOn(DataRetentionPlanService, 'recalculate');
        try {
            await call(recalculateEndpoint, 'POST', '/data-retention/plan/recalculate', token);
            await QueueHandler.awaitAll();
            expect(spy).not.toHaveBeenCalled();

            plan.recalculationStartedAt = new Date(Date.now() - 70 * 60 * 1000);
            await plan.save();
            expect(
                (await call(statusEndpoint, 'GET', '/data-retention/plan/status', token))
                    .recalculating,
            ).toBe(false);

            await call(recalculateEndpoint, 'POST', '/data-retention/plan/recalculate', token);
            await QueueHandler.awaitAll();
            expect(spy).toHaveBeenCalledTimes(1);
        } finally {
            spy.mockRestore();
        }
    });

    test('A plan that is being executed cannot be recalculated', async () => {
        const token = await initPlatformAdmin();
        const period = getDataRetentionPeriod(new Date());
        const plan = new DataRetentionPlan();
        plan.tenantId = TenantContext.currentOrRoot.tenantId;
        plan.periodStart = getDataRetentionPeriod(new Date(period.start.getTime() - 1)).start;
        plan.executeAt = period.start;
        plan.recordedAt = new Date();
        await plan.save();
        const member = await new MemberFactory({}).create();
        const item = await addItem(plan.id, member.id);

        await expect(
            call(recalculateEndpoint, 'POST', '/data-retention/plan/recalculate', token),
        ).rejects.toThrow(STExpect.simpleError({ code: 'plan_executing' }));
        expect(
            QueueHandler.isRunning({ queue: 'data-retention-plan-recalculation', id: plan.id }),
        ).toBe(false);

        // The member is gone: a recalculation would cancel the item
        await member.delete();
        await DataRetentionPlanService.recalculate(plan);
        expect((await DataRetentionPlannedItem.getByID(item.id))!.cancelledAt).toBeNull();
    });

    test('The status of a level without a plan is not recalculating', async () => {
        const token = await initPlatformAdmin();
        const status = await call(statusEndpoint, 'GET', '/data-retention/plan/status', token);
        expect(status.recalculating).toBe(false);
    });

    test('Administrators without full access cannot see or recalculate the plan', async () => {
        await initPlatformAdmin();
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Read }),
        }).create();
        const token = await SessionService.createSession(admin, { authenticatedAt: new Date() });

        await expect(call(getEndpoint, 'GET', '/data-retention/plan', token)).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
        await expect(
            call(statusEndpoint, 'GET', '/data-retention/plan/status', token),
        ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));
        await expect(
            call(recalculateEndpoint, 'POST', '/data-retention/plan/recalculate', token),
        ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));
    });
});
