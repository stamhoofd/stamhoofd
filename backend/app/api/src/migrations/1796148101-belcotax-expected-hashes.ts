import { Migration } from '@stamhoofd/node-database';
import { Document, DocumentTemplate } from '@stamhoofd/models';

import { SeedTools } from '../helpers/SeedTools.js';
import { BelcotaxDocumentStateService } from '../services/belcotax/BelcotaxDocumentStateService.js';

/**
 * The listener only sets the expected hash when a document or its template changes. Documents that existed before
 * would otherwise look up to date (both hashes null) and never be sent to Belcotax.
 */
export async function setBelcotaxExpectedHashes() {
    let templates = 0;

    await SeedTools.loop({
        query: DocumentTemplate.select().where('year', '>=', 2026),
        batchSize: 100,
        action: async (template) => {
            if (!BelcotaxDocumentStateService.isSentToBelcotax(template)) {
                return;
            }
            templates++;
            await SeedTools.loopBatched({
                query: Document.select().where('templateId', template.id),
                batchSize: 100,
                batchAction: async (documents) => {
                    await BelcotaxDocumentStateService.updateDocuments(template, documents);
                },
            });
        },
    });

    console.log('Set the expected Belcotax hash of the documents of ' + templates + ' templates');
}

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        console.log('skipped in tests');
        return;
    }

    await setBelcotaxExpectedHashes();
});
