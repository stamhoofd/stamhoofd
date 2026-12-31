import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { DocumentTemplate } from '@stamhoofd/models';
import {
    FiscalOrganiserField,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { SeedTools } from '../helpers/SeedTools.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Income year 2026 asks the first and last name of the Belcotax contact person separately. Templates of 2026 that
 * still have the single name get it split on the first space. Without a space everything becomes the first name and
 * the last name stays empty, so publishing asks for it. Older years keep the single name of their XML export.
 */
export function splitFiscalContactName(template: DocumentTemplate): boolean {
    if (
        template.privateSettings.templateDefinition.type !== 'fiscal' ||
        template.isLocked ||
        template.year !== 2026
    ) {
        return false;
    }

    const answers = template.settings.fieldAnswers;
    const old = answers.get(FiscalOrganiserField.ContactName);
    if (!(old instanceof RecordTextAnswer)) {
        return false;
    }

    const name = old.value?.trim() ?? '';
    const space = name.indexOf(' ');
    const firstName = space === -1 ? name : name.slice(0, space);
    const lastName = space === -1 ? '' : name.slice(space + 1).trim();

    for (const [id, value] of [
        [FiscalOrganiserField.ContactFirstName, firstName],
        [FiscalOrganiserField.ContactLastName, lastName],
    ] as const) {
        const existing = answers.get(id);
        // Saving the editor before this seed ran stores empty answers
        if (value && !(existing instanceof RecordTextAnswer && existing.value?.trim())) {
            answers.set(
                id,
                RecordTextAnswer.create({
                    settings: RecordSettings.create({ id, type: RecordType.Text }),
                    value,
                    date: old.date,
                    reviewedAt: old.reviewedAt,
                }),
            );
        }
    }
    answers.delete(FiscalOrganiserField.ContactName);
    return true;
}

export async function splitFiscalContactNames() {
    let updated = 0;

    const result = await SeedTools.loop({
        query: DocumentTemplate.select().where('isLocked', false).where('year', 2026),
        batchSize: 100,
        action: async (template) => {
            if (!splitFiscalContactName(template)) {
                return;
            }
            await template.save({ skipMarkSaved: true, skipSendEvents: true });
            updated++;
        },
    });

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Split the contact name of document templates',
        attributes: { count: updated, total: result.total },
    });
}

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    await splitFiscalContactNames();
});
