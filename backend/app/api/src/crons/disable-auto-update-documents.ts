import { registerTenantCron } from './helpers/registerTenantCron.js';
import { DocumentTemplate } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import { DocumentTemplateAutomaticUpdates } from '../helpers/DocumentTemplateAutomaticUpdates.js';

let lastRunDate: number | null = null;

registerTenantCron('disableAutoUpdateDocuments', disableAutoUpdateDocuments);

function shouldRun() {
    const now = new Date();

    if (now.getDate() === lastRunDate) {
        return false;
    }

    const hour = now.getHours();

    // between 5 and 6 AM
    if (hour !== 5 && STAMHOOFD.environment !== 'development') {
        return false;
    }

    return true;
}

async function disableAutoUpdateDocuments() {
    if (!shouldRun()) {
        return;
    }

    const now = new Date();
    lastRunDate = now.getDate();

    await disableAutoUpdateForFiscalDocuments(now);
    await disableAutoUpdateForOtherDocuments(now);
}

/**
 * Disable auto-update for fiscal documents on the 1st of March.
 * @returns if query was run
 */
export async function disableAutoUpdateForFiscalDocuments(now: Date): Promise<boolean> {
    const year = now.getFullYear() - 1;
    const end = DocumentTemplateAutomaticUpdates.getFiscalEnd(year);
    if (now.getMonth() !== end.getMonth() || now.getDate() !== end.getDate()) {
        return false;
    }

    // set updates enabled to false
    await SQL.update(DocumentTemplate.table)
        .set('updatesEnabled', false)
        .where('year', year)
        // where updates enabled
        .andWhere('updatesEnabled', true)
        .andWhere('deletedAt', null)
        // where type is fiscal
        .andWhere(
            SQL.jsonExtract(SQL.column('privateSettings'), '$.value.templateDefinition.type'),
            'fiscal',
        )
        .update();

    return true;
}

/**
 * Disable auto-update for documents, other then fiscal, that have been published 90 days ago.
 */
export async function disableAutoUpdateForOtherDocuments(now: Date) {
    const max = DocumentTemplateAutomaticUpdates.getPublishedBefore(now);

    const min = new Date(max);
    min.setDate(min.getDate() - 1);

    // set updates enabled to false
    await SQL.update(DocumentTemplate.table)
        .set('updatesEnabled', false)
        // where updates enabled
        .where('updatesEnabled', true)
        .andWhere('deletedAt', null)
        // where published 90 days ago
        .andWhere('publishedAt', '>=', min)
        .andWhere('publishedAt', '<', max)
        // where type is not fiscal
        .whereNot(
            SQL.jsonExtract(SQL.column('privateSettings'), '$.value.templateDefinition.type'),
            'fiscal',
        )
        .update();
}
