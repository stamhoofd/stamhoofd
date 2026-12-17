import {
    DataRetentionAction,
    DataRetentionCancelReason,
    DataRetentionHoldReason,
    DataRetentionObjectType,
    DataRetentionPlannedFields,
    DataRetentionTermStart,
} from '@stamhoofd/structures';

import type { DataRetentionDecision } from './DataRetentionPlanner.js';
import { recheckPlannedItem } from './DataRetentionPlanner.js';

const executeAt = new Date('2027-02-01T00:00:00.000Z');
const startAt = new Date('2022-01-01T00:00:00.000Z');

const item = { termMonths: 60, startAt, fields: null, termStart: null };

function decision(overrides: Partial<DataRetentionDecision> = {}): DataRetentionDecision {
    return {
        objectType: DataRetentionObjectType.Member,
        objectId: 'member',
        organizationId: null,
        action: DataRetentionAction.Anonymize,
        key: 'members',
        keyName: null,
        fields: null,
        termMonths: 60,
        startAt,
        dueAt: new Date('2027-01-01T00:00:00.000Z'),
        heldBy: [],
        ...overrides,
    };
}

describe('recheckPlannedItem', () => {
    test('Executes what is still due', () => {
        expect(recheckPlannedItem(item, decision(), executeAt)).toEqual({ fields: null });
    });

    test('An object that is gone was deleted in the meantime', () => {
        expect(recheckPlannedItem(item, undefined, executeAt)).toEqual({
            cancelReason: DataRetentionCancelReason.Deleted,
        });
    });

    test('A longer term, or never, is a term that was extended', () => {
        expect(
            recheckPlannedItem(
                item,
                decision({ termMonths: 72, dueAt: new Date('2028-01-01') }),
                executeAt,
            ),
        ).toEqual({ cancelReason: DataRetentionCancelReason.TermExtended });
        expect(
            recheckPlannedItem(item, decision({ termMonths: null, dueAt: null }), executeAt),
        ).toEqual({ cancelReason: DataRetentionCancelReason.TermExtended });
    });

    test('A later start is a more recent registration', () => {
        expect(
            recheckPlannedItem(
                item,
                decision({ startAt: new Date('2026-06-30'), dueAt: new Date('2031-06-30') }),
                executeAt,
            ),
        ).toEqual({ cancelReason: DataRetentionCancelReason.LaterStart });
    });

    test('A term after last checked that is no longer due was checked again', () => {
        const reviewedItem = {
            ...item,
            termMonths: 24,
            startAt: new Date('2025-01-01T00:00:00.000Z'),
            termStart: DataRetentionTermStart.Reviewed,
        };
        expect(
            recheckPlannedItem(
                reviewedItem,
                decision({
                    reviewedStartAt: new Date('2026-06-01T00:00:00.000Z'),
                    dueAt: new Date('2028-06-01'),
                }),
                executeAt,
            ),
        ).toEqual({ cancelReason: DataRetentionCancelReason.Reviewed });

        // Same check date, but the term itself became longer
        expect(
            recheckPlannedItem(
                reviewedItem,
                decision({
                    reviewedStartAt: reviewedItem.startAt,
                    termMonths: 72,
                    dueAt: new Date('2028-01-01'),
                }),
                executeAt,
            ),
        ).toEqual({ cancelReason: DataRetentionCancelReason.TermExtended });
    });

    test('A reason to keep the object cancels the item', () => {
        expect(
            recheckPlannedItem(
                item,
                decision({ heldBy: [DataRetentionHoldReason.OpenBalance] }),
                executeAt,
            ),
        ).toEqual({ cancelReason: DataRetentionCancelReason.Held });
    });

    test('Only erases the data that is in both plans', () => {
        const planned = {
            ...item,
            fields: DataRetentionPlannedFields.create({ recordIds: ['a', 'b'] }),
        };
        const result = recheckPlannedItem(
            planned,
            decision({
                action: DataRetentionAction.EraseData,
                fields: DataRetentionPlannedFields.create({ recordIds: ['b', 'c'] }),
            }),
            executeAt,
        );
        expect('fields' in result && result.fields?.recordIds).toEqual(['b']);

        expect(
            recheckPlannedItem(
                planned,
                decision({
                    action: DataRetentionAction.EraseData,
                    fields: DataRetentionPlannedFields.create({ recordIds: ['c'] }),
                }),
                executeAt,
            ),
        ).toEqual({ cancelReason: DataRetentionCancelReason.Deleted });
    });

    test('Audit logs: only the lines that are due in both plans are deleted', () => {
        const planned = DataRetentionPlannedFields.create({
            before: new Date('2025-02-01T00:00:00.000Z'),
        });
        const auditLogItem = { termMonths: 24, startAt, fields: planned, termStart: null };
        const earlier = new Date('2024-02-01T00:00:00.000Z');

        const longer = recheckPlannedItem(
            auditLogItem,
            decision({ fields: DataRetentionPlannedFields.create({ before: earlier }) }),
            executeAt,
        );
        expect('fields' in longer && longer.fields?.before).toEqual(earlier);

        const later = recheckPlannedItem(
            auditLogItem,
            decision({
                fields: DataRetentionPlannedFields.create({
                    before: new Date('2026-02-01T00:00:00.000Z'),
                }),
            }),
            executeAt,
        );
        expect('fields' in later && later.fields?.before).toEqual(planned.before);
    });
});
