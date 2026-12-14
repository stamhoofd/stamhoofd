import type { Document, DocumentTemplatePrivate } from '@stamhoofd/structures';
import { BelcotaxDocument } from '@stamhoofd/structures';
import { FiscalDocumentYearHelper } from '@stamhoofd/utility';

import { fiscal } from './definitions/fiscal';

/**
 * From income year 2026 Belcotax identifies a fiscal document by its key, so documents no longer get a sequential number.
 */
export function hasDocumentNumbers(template: DocumentTemplatePrivate) {
    return template.privateSettings.templateDefinition.type !== fiscal.type || new FiscalDocumentYearHelper().isXmlExportSupported(template.year);
}

export function getBelcotaxKey(template: DocumentTemplatePrivate, document: Document) {
    return BelcotaxDocument.ficheKey(template.year, document.id);
}

/**
 * With the feature flag, the API sends the documents of these templates to Belcotax
 */
export function isSentToBelcotax(template: DocumentTemplatePrivate) {
    return !hasDocumentNumbers(template);
}
