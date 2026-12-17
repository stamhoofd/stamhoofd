import { DataRetentionKey } from '@stamhoofd/structures';

import { planEmail } from './DataRetentionEmailPlanner.js';
import { isDecisionDue } from './DataRetentionPlanner.js';

const executeAt = new Date('2027-01-31T23:00:00.000Z');

function lookup(terms: Record<string, number | null> = {}) {
    return (key: string) => (key in terms ? terms[key] : undefined);
}

describe('planEmail', () => {
    test('The term starts when the email was sent', () => {
        const decision = planEmail(
            {
                id: 'email',
                organizationId: 'organization',
                sentAt: new Date('2024-12-01T10:00:00.000Z'),
                createdAt: new Date('2020-01-01T10:00:00.000Z'),
            },
            lookup(),
        );
        expect(decision.key).toBe(DataRetentionKey.Emails);
        expect(decision.startAt).toEqual(new Date('2024-12-01T10:00:00.000Z'));
        expect(isDecisionDue(decision, executeAt)).toBe(true);
    });

    test('A draft starts when it was created', () => {
        const decision = planEmail(
            {
                id: 'email',
                organizationId: null,
                sentAt: null,
                createdAt: new Date('2025-06-01T10:00:00.000Z'),
            },
            lookup({ [DataRetentionKey.Emails]: 24 }),
        );
        expect(decision.organizationId).toBeNull();
        expect(isDecisionDue(decision, executeAt)).toBe(false);
    });
});
