import { setExceptionReporter, subscribeToExceptions } from '@stamhoofd/common-errors';
import { vi } from 'vitest';
import { DocumentSettings, DocumentTemplatePrivate } from './Document.js';
import { RecordTextAnswer } from './members/records/RecordAnswer.js';
import { RecordSettings, RecordType } from './members/records/RecordSettings.js';

describe('document template field-answer filters', () => {
    test('malformed filter operands do not create exception reports', ({ onTestFinished }) => {
        const report = vi.fn();
        setExceptionReporter(report);
        onTestFinished(() => setExceptionReporter(undefined));
        const template = DocumentTemplatePrivate.create({ year: 2026 });
        expect(template.doesMatchFilter({ $in: 'invalid' })).toBe(false);
        expect(template.doesMatchFilter({ $elemMatch: {} })).toBe(false);
        expect(template.doesMatchFilter({ $length: { $eq: 1 } })).toBe(false);
        expect(report).not.toHaveBeenCalled();
    });

    test('reports an unexpected filter failure and keeps the non-match fallback', ({
        onTestFinished,
    }) => {
        const failure = new Error('answer lookup failed');
        const settings = DocumentSettings.create({});
        vi.spyOn(settings.fieldAnswers, 'values').mockImplementation(() => {
            throw failure;
        });
        const template = DocumentTemplatePrivate.create({ year: 2026, settings });
        const report = vi.fn();
        onTestFinished(subscribeToExceptions(report));
        expect(template.doesMatchFilter({})).toBe(false);
        expect(report).toHaveBeenCalledExactlyOnceWith('shared.document.filter', failure);
    });

    test('registers configured answer IDs, including dotted IDs', () => {
        const answer = RecordTextAnswer.create({
            settings: RecordSettings.create({ id: 'member.firstName', type: RecordType.Text }),
            value: 'Jane',
        });
        const template = DocumentTemplatePrivate.create({
            year: 2026,
            settings: DocumentSettings.create({
                fieldAnswers: new Map([[answer.settings.id, answer]]),
            }),
        });
        expect(
            template.doesMatchFilter({ fieldAnswers: { 'member.firstName': { $eq: 'Jane' } } }),
        ).toBe(true);
        expect(
            template.doesMatchFilter({ fieldAnswers: { 'member.firstName': { $eq: 'Other' } } }),
        ).toBe(false);
    });
});
