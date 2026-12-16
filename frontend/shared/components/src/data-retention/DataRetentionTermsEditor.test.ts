import { AuditLogType, buildDataRetentionContext, DataRetentionKey, DataRetentionMemberField, DataRetentionSettings, DataRetentionTerm, getDataRetentionAuditLogTypeKey, getDataRetentionMemberFieldKey } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';

import { DataRetentionTermsEditor } from './DataRetentionTermsEditor';

const context = buildDataRetentionContext({ platformCategories: [], organizationCategories: [], groups: [] });
const nationalRegisterNumber = getDataRetentionMemberFieldKey(DataRetentionMemberField.NationalRegisterNumber);
const securityCodeUsed = getDataRetentionAuditLogTypeKey(AuditLogType.MemberSecurityCodeUsed);

function createEditor(terms: Record<string, number | null>) {
    return new DataRetentionTermsEditor(DataRetentionSettings.create({
        organizationTerms: Object.entries(terms).map(([key, months]) => DataRetentionTerm.create({ key, months })),
    }));
}

describe('DataRetentionTermsEditor.hasShorterTerms', () => {
    test('a shorter base term is shorter', () => {
        const editor = createEditor({ [DataRetentionKey.Members]: 60 });
        editor.setOwnTerm(DataRetentionKey.Members, 24);
        expect(editor.hasShorterTerms(context)).toBe(true);
    });

    test('a longer base term is not shorter', () => {
        const editor = createEditor({ [DataRetentionKey.Members]: 60 });
        editor.setOwnTerm(DataRetentionKey.Members, 120);
        expect(editor.hasShorterTerms(context)).toBe(false);
    });

    test('a field that is erased sooner is shorter, and following the base term again is not', () => {
        const editor = createEditor({ [DataRetentionKey.Members]: 60, [nationalRegisterNumber]: 24 });
        editor.setOwnTerm(nationalRegisterNumber, 12);
        expect(editor.hasShorterTerms(context)).toBe(true);

        editor.setOwnTerm(nationalRegisterNumber, null);
        expect(editor.hasShorterTerms(context)).toBe(false);
    });

    test('a type of audit logs that is kept longer than the audit logs is not shorter', () => {
        const editor = createEditor({ [DataRetentionKey.AuditLogs]: 24 });
        editor.setOwnTerm(securityCodeUsed, 60);
        expect(editor.hasShorterTerms(context)).toBe(false);

        editor.setOwnTerm(securityCodeUsed, 12);
        expect(editor.hasShorterTerms(context)).toBe(true);
    });
});

describe('DataRetentionTermsEditor.hasOwnTermShorterThan', () => {
    test('a key that only follows a short parent term does not count', () => {
        const editor = createEditor({ [DataRetentionKey.Members]: 12 });
        expect(editor.hasOwnTermShorterThan([nationalRegisterNumber], 24)).toBe(false);
    });

    test('a key with its own shorter term counts, including changes that are not saved', () => {
        const editor = createEditor({ [DataRetentionKey.Members]: 60, [nationalRegisterNumber]: 24 });
        expect(editor.hasOwnTermShorterThan([nationalRegisterNumber], 24)).toBe(false);

        editor.setOwnTerm(nationalRegisterNumber, 12);
        expect(editor.hasOwnTermShorterThan([nationalRegisterNumber], 24)).toBe(true);
    });

    test('a shorter term after last checked counts', () => {
        const editor = createEditor({ [DataRetentionKey.Members]: 60, [nationalRegisterNumber]: 36 });
        editor.setReviewedTerm(nationalRegisterNumber, 12);
        expect(editor.hasOwnTermShorterThan([nationalRegisterNumber], 24)).toBe(true);
    });
});

describe('DataRetentionTermsEditor copy for a waiting list within its group', () => {
    test('changes in the copy only reach the original when merged', () => {
        const group = createEditor({ [DataRetentionKey.Members]: 60 });
        group.setOwnTerm(nationalRegisterNumber, 24);

        const waitingList = group.copy();
        const opened = group.copy();
        expect(waitingList.getOwnTerm(nationalRegisterNumber)).toBe(24);
        expect(waitingList.differsFrom(opened)).toBe(false);

        waitingList.setOwnTerm(nationalRegisterNumber, 12);
        waitingList.setReviewedTerm(nationalRegisterNumber, 6);
        expect(waitingList.differsFrom(opened)).toBe(true);
        expect(group.getOwnTerm(nationalRegisterNumber)).toBe(24);

        waitingList.mergeInto(group);
        expect(group.getOwnTerm(nationalRegisterNumber)).toBe(12);
        expect(group.getReviewedTerm(nationalRegisterNumber)).toBe(6);
    });

    test('setting a term back to what it was when opened is no change', () => {
        const group = createEditor({ [DataRetentionKey.Members]: 60, [nationalRegisterNumber]: 24 });
        const waitingList = group.copy();
        const opened = group.copy();

        waitingList.setOwnTerm(nationalRegisterNumber, 12);
        waitingList.setOwnTerm(nationalRegisterNumber, 24);
        expect(waitingList.differsFrom(opened)).toBe(false);
    });
});

describe('DataRetentionTermsEditor term after last checked', () => {
    test('a change of only the term after last checked sends both terms', () => {
        const editor = createEditor({ [DataRetentionKey.Members]: 60, [nationalRegisterNumber]: 24 });
        editor.setReviewedTerm(nationalRegisterNumber, 12);
        expect(editor.getReviewedTerm(nationalRegisterNumber)).toBe(12);
        expect(editor.getChanges().map(t => [t.key, t.months, t.reviewedMonths])).toEqual([[nationalRegisterNumber, 24, 12]]);

        editor.setReviewedTerm(nationalRegisterNumber, null);
        expect(editor.hasChanges).toBe(false);
    });

    test('a new or shorter term after last checked is shorter', () => {
        const editor = new DataRetentionTermsEditor(DataRetentionSettings.create({
            organizationTerms: [
                DataRetentionTerm.create({ key: DataRetentionKey.Members, months: 60 }),
                DataRetentionTerm.create({ key: nationalRegisterNumber, months: 24, reviewedMonths: 12 }),
            ],
        }));
        editor.setReviewedTerm(nationalRegisterNumber, 18);
        expect(editor.hasShorterTerms(context)).toBe(false);

        editor.setReviewedTerm(nationalRegisterNumber, 6);
        expect(editor.hasShorterTerms(context)).toBe(true);
    });
});
