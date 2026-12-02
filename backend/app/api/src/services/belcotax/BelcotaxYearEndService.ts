import { DocumentTemplate } from '@stamhoofd/models';
import { DocumentStatus } from '@stamhoofd/structures';

import { BelcotaxDocumentStateService } from './BelcotaxDocumentStateService.js';
import { BelcotaxMailService } from './BelcotaxMailService.js';
import { BelcotaxSubmissionService } from './BelcotaxSubmissionService.js';

/**
 * Closes the previous income year of fiscal templates that are sent to Belcotax, from 1 March on: published
 * templates stop changing by themselves, and the administrators are told about a template that is still a draft.
 */
export class BelcotaxYearEndService {
    static async run(now: Date) {
        const firstOfMarch = new Date(now.getFullYear(), 2, 1);
        if (now < firstOfMarch) {
            return;
        }

        // A template made after 1 March is not switched off or mailed about right after it was made
        const templates = (
            await DocumentTemplate.select()
                .where('year', now.getFullYear() - 1)
                .andWhere('deletedAt', null)
                .andWhere('fiscalYearClosedAt', null)
                .andWhere('createdAt', '<', firstOfMarch)
                .fetch()
        ).filter((t) => BelcotaxDocumentStateService.isSentToBelcotax(t));
        const enabled = await BelcotaxSubmissionService.getEnabledOrganizationIds(
            templates.map((t) => t.organizationId),
        );

        for (const template of templates) {
            if (!enabled.has(template.organizationId)) {
                continue;
            }

            // Without save(): a locked template can not be saved, and its updatedAt should not change
            const update = DocumentTemplate.update().set('fiscalYearClosedAt', now);
            if (template.status === DocumentStatus.Published) {
                update.set('updatesEnabled', false);
            }
            await update.where('id', template.id).update();

            if (template.status === DocumentStatus.Draft) {
                await BelcotaxMailService.mailDraftTemplate(template);
            }
        }
    }
}
