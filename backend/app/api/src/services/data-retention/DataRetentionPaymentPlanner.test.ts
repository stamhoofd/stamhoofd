import {
    DataRetentionCancelReason,
    DataRetentionKey,
    DataRetentionObjectType,
    DataRetentionPlannedFields,
} from '@stamhoofd/structures';

import type { PaymentGroupFacts, PaymentGroupPart } from './DataRetentionPaymentGroupLoader.js';
import type { PaymentGroupLevels } from './DataRetentionPaymentPlanner.js';
import {
    getPaymentGroupObjectId,
    getPaymentGroupTermStart,
    isPaymentGroupPartDue,
    planPaymentGroup,
} from './DataRetentionPaymentPlanner.js';
import { isDecisionDue, recheckPlannedItem } from './DataRetentionPlanner.js';

const executeAt = new Date('2027-01-31T23:00:00.000Z');
const old = new Date('2025-06-01T10:00:00.000Z');
const recent = new Date('2026-12-01T10:00:00.000Z');

function part(
    id: string,
    dates: Date[],
    overrides: Partial<PaymentGroupPart> = {},
): PaymentGroupPart {
    return { id, organizationId: 'organization', payingOrganizationId: null, dates, ...overrides };
}

function facts(overrides: Partial<PaymentGroupFacts> = {}): PaymentGroupFacts {
    return {
        balanceItems: [part('b2', [old]), part('b1', [old])],
        payments: [part('p1', [old])],
        invoices: [part('i1', [old])],
        billsApplicationFee: false,
        ...overrides,
    };
}

/**
 * The platform (null) has a term of 12 months, organizations the default, except the ones in terms.
 */
function levels(
    terms: Record<string, number | null> = { organization: 12 },
    overrides: Partial<PaymentGroupLevels> = {},
): PaymentGroupLevels {
    return {
        getLevel: (organizationId) => (organizationId === 'membership' ? null : organizationId),
        isStamhoofd: () => false,
        getLookup: (level) => (key) => {
            if (key !== (DataRetentionKey.Payments as string)) {
                return undefined;
            }
            const id = level ?? 'platform';
            return id in terms ? terms[id] : id === 'platform' ? 12 : undefined;
        },
        ...overrides,
    };
}

describe('planPaymentGroup', () => {
    test('The whole group is one planned item with the ids of its parts', () => {
        const decision = planPaymentGroup(facts(), levels())!;
        expect(decision.objectType).toBe(DataRetentionObjectType.PaymentGroup);
        expect(decision.objectId).toBe('b1');
        expect(decision.organizationId).toBe('organization');
        expect(decision.fields?.balanceItemIds).toEqual(['b1', 'b2']);
        expect(decision.fields?.paymentIds).toEqual(['p1']);
        expect(decision.fields?.invoiceIds).toEqual(['i1']);
        expect(decision.objectCount).toBe(3);
        expect(decision.heldBy).toEqual([]);
        expect(isDecisionDue(decision, executeAt)).toBe(true);
    });

    test('The term starts at the latest date of the whole group', () => {
        const group = facts({ invoices: [part('i1', [old, recent])] });
        expect(getPaymentGroupTermStart(group)).toEqual(recent);
        expect(isDecisionDue(planPaymentGroup(group, levels())!, executeAt)).toBe(false);
    });

    test('Open amounts are deleted too: a balance item without payments is a group of its own', () => {
        const decision = planPaymentGroup(facts({ payments: [], invoices: [] }), levels())!;
        expect(decision.objectCount).toBe(2);
        expect(isDecisionDue(decision, executeAt)).toBe(true);
    });

    test('A payment without balance items is anchored on its own id', () => {
        expect(
            getPaymentGroupObjectId({
                balanceItems: [],
                payments: [part('p2', []), part('p1', [])],
            }),
        ).toBe('p1');
    });

    test('Between the platform and an organization, the longest term applies, in the plan of the platform', () => {
        const group = facts({
            balanceItems: [
                part('b1', [old], {
                    organizationId: 'membership',
                    payingOrganizationId: 'organization',
                }),
            ],
            payments: [
                part('p1', [old], {
                    organizationId: 'membership',
                    payingOrganizationId: 'organization',
                }),
            ],
            invoices: [],
        });

        const longest = planPaymentGroup(group, levels({ organization: 120 }))!;
        expect(longest.organizationId).toBeNull();
        expect(longest.termMonths).toBe(120);
        expect(isDecisionDue(longest, executeAt)).toBe(false);

        const short = planPaymentGroup(group, levels({ organization: 12 }))!;
        expect(short.termMonths).toBe(12);
        expect(isDecisionDue(short, executeAt)).toBe(true);

        // Never at one of the levels keeps the group
        expect(planPaymentGroup(group, levels({ organization: null }))!.termMonths).toBeNull();
    });

    test('What Stamhoofd itself charges or collects is never planned', () => {
        const stamhoofd = levels({ organization: 12 }, { isStamhoofd: (id) => id === 'stamhoofd' });
        expect(
            planPaymentGroup(
                facts({ payments: [part('p1', [old], { organizationId: 'stamhoofd' })] }),
                stamhoofd,
            ),
        ).toBeNull();
        expect(
            planPaymentGroup(
                facts({ balanceItems: [part('b1', [old], { payingOrganizationId: 'stamhoofd' })] }),
                stamhoofd,
            ),
        ).toBeNull();
        expect(planPaymentGroup(facts({ billsApplicationFee: true }), levels())).toBeNull();
    });

    test('A group with data of a level that is not planned, or of two organizations, is never planned', () => {
        const notPlanned = levels(
            { organization: 12 },
            { getLevel: (id) => (id === 'organization' ? id : undefined) },
        );
        expect(
            planPaymentGroup(
                facts({ invoices: [part('i1', [old], { organizationId: null })] }),
                notPlanned,
            ),
        ).toBeNull();
        expect(
            planPaymentGroup(
                facts({ invoices: [part('i1', [old], { organizationId: 'other' })] }),
                levels(),
            ),
        ).toBeNull();
    });
});

describe('isPaymentGroupPartDue', () => {
    test('A part is only expanded when its own term passed', () => {
        expect(isPaymentGroupPartDue(part('b1', [old]), levels(), executeAt)).toBe(true);
        expect(isPaymentGroupPartDue(part('b1', [recent]), levels(), executeAt)).toBe(false);
        expect(
            isPaymentGroupPartDue(part('b1', [old]), levels({ organization: null }), executeAt),
        ).toBe(false);
        expect(
            isPaymentGroupPartDue(
                part('b1', [old]),
                levels({}, { isStamhoofd: () => true }),
                executeAt,
            ),
        ).toBe(false);
    });
});

describe('recheckPlannedItem for payment groups', () => {
    const planned = planPaymentGroup(facts(), levels())!;
    const item = {
        termMonths: planned.termMonths,
        startAt: planned.startAt,
        fields: planned.fields,
        termStart: null,
    };

    test('Parts that are gone are left out', () => {
        const current = planPaymentGroup(facts({ payments: [] }), levels())!;
        const result = recheckPlannedItem(item, current, executeAt);
        expect(result).toEqual({
            fields: DataRetentionPlannedFields.create({
                balanceItemIds: ['b1', 'b2'],
                paymentIds: [],
                invoiceIds: ['i1'],
            }),
        });
    });

    test('A group with a part that was not planned is not deleted', () => {
        const current = planPaymentGroup(
            facts({ payments: [part('p1', [old]), part('p2', [old])] }),
            levels(),
        )!;
        expect(recheckPlannedItem(item, current, executeAt)).toEqual({
            cancelReason: DataRetentionCancelReason.LaterStart,
        });
    });
});
