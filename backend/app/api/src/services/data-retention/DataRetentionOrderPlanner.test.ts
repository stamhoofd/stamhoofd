import {
    buildDataRetentionContext,
    DataRetentionAction,
    DataRetentionHoldReason,
    DataRetentionKey,
    DataRetentionOrderField,
    getDataRetentionOrderFieldKey,
    getDataRetentionOrderRecordCategoryKey,
    RecordCategory,
    RecordSettings,
} from '@stamhoofd/structures';

import type { OrderRetentionFacts } from './DataRetentionFactsLoader.js';
import type { OrderPlanInput } from './DataRetentionOrderPlanner.js';
import { planOrder, selectOrderDecisionsToRecord } from './DataRetentionOrderPlanner.js';
import { isDecisionDue } from './DataRetentionPlanner.js';

const executeAt = new Date('2027-01-31T23:00:00.000Z');

const record = RecordSettings.create({ id: 'record' });
const category = RecordCategory.create({ id: 'allergies', records: [record] });
const webshop = { id: 'webshop', name: 'Spaghettiavond', recordCategories: [category] };
const categoryKey = getDataRetentionOrderRecordCategoryKey('webshop', 'allergies');
const phoneKey = getDataRetentionOrderFieldKey(DataRetentionOrderField.Phone);

function facts(overrides: Partial<OrderRetentionFacts> = {}): OrderRetentionFacts {
    return {
        id: 'order',
        organizationId: 'organization',
        webshopId: 'webshop',
        createdAt: new Date('2023-06-01T10:00:00.000Z'),
        eventDate: null,
        anonymizedAt: null,
        hasOpenBalance: false,
        answerIds: [],
        ...overrides,
    };
}

function input(terms: Record<string, number | null>): OrderPlanInput {
    return {
        lookup: (key) => (key in terms ? terms[key] : undefined),
        context: buildDataRetentionContext({
            platformCategories: [],
            organizationCategories: [],
            groups: [],
            webshops: [webshop],
        }),
        webshop,
        isExistingRecord: () => true,
        executeAt,
        now: new Date('2027-01-01T03:00:00.000Z'),
    };
}

function due(decisions: ReturnType<typeof planOrder>) {
    return decisions.filter((decision) => isDecisionDue(decision, executeAt));
}

describe('planOrder', () => {
    test('Orders are anonymized after 3 years by default, in the plan of their organization', () => {
        const [anonymize] = due(planOrder(facts(), input({})));
        expect(anonymize.action).toBe(DataRetentionAction.Anonymize);
        expect(anonymize.key).toBe(DataRetentionKey.Orders);
        expect(anonymize.organizationId).toBe('organization');
    });

    test('The term starts at the pickup moment or event when that is later than the order', () => {
        const decisions = planOrder(
            facts({ eventDate: new Date('2024-06-01T10:00:00.000Z') }),
            input({}),
        );
        expect(due(decisions)).toEqual([]);
        expect(decisions[0].startAt).toEqual(new Date('2024-06-01T10:00:00.000Z'));
    });

    test('An open balance holds anonymizing, but not erasing sooner', () => {
        const decisions = due(
            planOrder(
                facts({ hasOpenBalance: true }),
                input({ [phoneKey]: 12, [categoryKey]: 12 }),
            ),
        );
        expect(decisions.map((d) => [d.action, d.key, d.heldBy])).toEqual([
            [
                DataRetentionAction.Anonymize,
                DataRetentionKey.Orders,
                [DataRetentionHoldReason.OpenBalance],
            ],
            [DataRetentionAction.EraseData, phoneKey, []],
            [DataRetentionAction.EraseData, categoryKey, []],
        ]);
        expect(decisions[1].fields?.orderField).toBe(DataRetentionOrderField.Phone);
        expect(decisions[2].fields?.recordIds).toEqual(['record']);
        expect(decisions[2].keyName).toMatch(/^Spaghettiavond › /);
    });

    test('Anonymized orders have nothing left to plan', () => {
        expect(planOrder(facts({ anonymizedAt: new Date() }), input({}))).toEqual([]);
    });
});

describe('selectOrderDecisionsToRecord', () => {
    test('Anonymizing replaces erasing', () => {
        const decisions = planOrder(facts(), input({ [phoneKey]: 12 }));
        expect(selectOrderDecisionsToRecord(decisions, executeAt).map((d) => d.action)).toEqual([
            DataRetentionAction.Anonymize,
        ]);
    });

    test('Erasing runs when anonymizing is held, and only what is due', () => {
        const decisions = planOrder(
            facts({ hasOpenBalance: true, createdAt: new Date('2025-06-01T10:00:00.000Z') }),
            input({ [phoneKey]: 12 }),
        );
        expect(selectOrderDecisionsToRecord(decisions, executeAt).map((d) => d.key)).toEqual([
            phoneKey,
        ]);
    });
});
