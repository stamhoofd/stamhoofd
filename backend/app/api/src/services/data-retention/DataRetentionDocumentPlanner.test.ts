import { DataRetentionKey } from '@stamhoofd/structures';

import type { DocumentRetentionFacts } from './DataRetentionDocumentPlanner.js';
import { getDocumentTermStart, planDocument } from './DataRetentionDocumentPlanner.js';
import { isDecisionDue } from './DataRetentionPlanner.js';

const executeAt = new Date('2027-01-31T23:00:00.000Z');

function facts(overrides: Partial<DocumentRetentionFacts> = {}): DocumentRetentionFacts {
    return {
        id: 'document',
        organizationId: 'organization',
        createdAt: new Date('2017-03-01T10:00:00.000Z'),
        year: 2016,
        isFiscal: true,
        ...overrides,
    };
}

function lookup(terms: Record<string, number | null> = {}) {
    return (key: string) => (key in terms ? terms[key] : undefined);
}

describe('planDocument', () => {
    test('The term starts at the end of the year of the template, in Belgian time', () => {
        expect(getDocumentTermStart(facts())).toEqual(new Date('2016-12-31T23:00:00.000Z'));
    });

    test('Without a year, the term starts when the document was created', () => {
        expect(getDocumentTermStart(facts({ year: null }))).toEqual(facts().createdAt);
    });

    test('Fiscal certificates and other documents have their own term', () => {
        const fiscal = planDocument(facts(), lookup());
        expect(fiscal.key).toBe(DataRetentionKey.FiscalDocuments);
        expect(fiscal.termMonths).toBe(120);
        expect(isDecisionDue(fiscal, executeAt)).toBe(true);

        const other = planDocument(
            facts({ isFiscal: false, year: 2024 }),
            lookup({ [DataRetentionKey.OtherDocuments]: 12 }),
        );
        expect(other.key).toBe(DataRetentionKey.OtherDocuments);
        expect(other.termMonths).toBe(12);
        expect(isDecisionDue(other, executeAt)).toBe(true);

        // A shorter term of other documents does not apply to fiscal certificates
        const notDue = planDocument(
            facts({ year: 2024 }),
            lookup({ [DataRetentionKey.OtherDocuments]: 12 }),
        );
        expect(isDecisionDue(notDue, executeAt)).toBe(false);
    });

    test('Documents are in the plan of their organization and are never held', () => {
        const decision = planDocument(facts(), lookup());
        expect(decision.organizationId).toBe('organization');
        expect(decision.heldBy).toEqual([]);
    });
});
