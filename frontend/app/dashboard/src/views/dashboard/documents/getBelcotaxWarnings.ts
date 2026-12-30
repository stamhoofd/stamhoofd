import type { Document, DocumentTemplatePrivate } from '@stamhoofd/structures';
import { BelcotaxDocument, RecordWarning, RecordWarningType, TranslatedString } from '@stamhoofd/structures';

import { hasDocumentNumbers } from './hasDocumentNumbers';

/**
 * Why Belcotax would refuse a fiscal certificate from 2026. Not stored: the same check that marks the document
 * incomplete runs again on its answers.
 */
export function getBelcotaxWarnings(template: DocumentTemplatePrivate, document: Document): RecordWarning[] {
    if (hasDocumentNumbers(template)) {
        return [];
    }
    // The field itself already explains some of them, such as a national register number with a wrong check digit
    const issues = BelcotaxDocument.getIssues(document.data.fieldAnswers).filter((issue) => {
        const answer = document.data.fieldAnswers.get(issue.field);
        return !answer?.getWarnings().some(warning => warning.type === RecordWarningType.Error);
    });
    return issues.map(issue => RecordWarning.create({
        id: 'belcotax.' + issue.field,
        text: TranslatedString.create(issue.message),
        type: RecordWarningType.Error,
    }));
}
