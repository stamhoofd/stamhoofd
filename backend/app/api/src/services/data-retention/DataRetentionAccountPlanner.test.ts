import {
    DATA_RETENTION_ACCOUNT_ACTIVITY_TRACKED_SINCE,
    DataRetentionHoldReason,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';

import {
    getAccountPlanLevel,
    getAccountTermStart,
    planAccount,
} from './DataRetentionAccountPlanner.js';
import type { AccountRetentionFacts } from './DataRetentionFactsLoader.js';
import { isDecisionDue } from './DataRetentionPlanner.js';

const executeAt = new Date('2030-01-31T23:00:00.000Z');

function facts(overrides: Partial<AccountRetentionFacts> = {}): AccountRetentionFacts {
    return {
        id: 'user',
        organizationId: 'organization',
        lastActiveAt: null,
        createdAt: new Date('2020-01-01T10:00:00.000Z'),
        hasAdminPermissions: false,
        hasLinkedMember: false,
        hasOpenBalance: false,
        ...overrides,
    };
}

const lookup = () => undefined;

describe('planAccount', () => {
    test('The term starts at the last sign in', () => {
        const lastActiveAt = new Date('2026-09-01T10:00:00.000Z');
        expect(getAccountTermStart(facts({ lastActiveAt }))).toEqual(lastActiveAt);
    });

    test('Without a sign in since we keep track of it, the term starts at that date, or at the creation date when that is later', () => {
        expect(getAccountTermStart(facts())).toEqual(DATA_RETENTION_ACCOUNT_ACTIVITY_TRACKED_SINCE);
        const createdAt = new Date('2026-10-01T10:00:00.000Z');
        expect(getAccountTermStart(facts({ createdAt }))).toEqual(createdAt);
    });

    test('Accounts with administrator permissions, a linked member or an open balance are kept', () => {
        expect(planAccount(facts(), null, lookup).heldBy).toEqual([]);
        expect(
            planAccount(
                facts({ hasAdminPermissions: true, hasLinkedMember: true, hasOpenBalance: true }),
                null,
                lookup,
            ).heldBy,
        ).toEqual([
            DataRetentionHoldReason.AdminAccount,
            DataRetentionHoldReason.LinkedMember,
            DataRetentionHoldReason.OpenBalance,
        ]);
    });

    test('Due 3 years after the start by default', () => {
        expect(isDecisionDue(planAccount(facts(), null, lookup), executeAt)).toBe(true);
        expect(
            isDecisionDue(
                planAccount(
                    facts({ lastActiveAt: new Date('2027-06-01T10:00:00.000Z') }),
                    null,
                    lookup,
                ),
                executeAt,
            ),
        ).toBe(false);
    });

    test('Within a platform accounts are in the plan of the platform, otherwise in the plan of their organization', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        expect(getAccountPlanLevel(facts())).toEqual({ organizationId: null });

        TestUtils.setEnvironment('userMode', 'organization');
        expect(getAccountPlanLevel(facts())).toEqual({ organizationId: 'organization' });
        expect(getAccountPlanLevel(facts({ organizationId: null }))).toBeNull();
    });
});
