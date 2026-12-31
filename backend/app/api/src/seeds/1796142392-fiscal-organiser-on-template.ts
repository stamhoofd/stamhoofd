import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { DocumentTemplate, Organization } from '@stamhoofd/models';
import type { RecordAnswer } from '@stamhoofd/structures';
import {
    FiscalOrganiserField,
    RecordAddressAnswer,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { SeedTools } from '../helpers/SeedTools.js';

const logger = logs.getLogger('@stamhoofd/backend');

function getSettings(template: DocumentTemplate, id: string, type: RecordType) {
    const field = template.privateSettings.templateDefinition.fieldCategories
        .flatMap((c) => c.getAllRecords())
        .find((r) => r.id === id);
    return field ?? RecordSettings.create({ id, type });
}

/**
 * Fiscal certificates no longer fall back to the organization settings for their organiser. An answer only replaced
 * that fallback when it was missing (an empty answer was rendered empty), so only missing answers get the value the
 * fallback produced. The fiscal XML used the organization name and address of the settings: it now uses the
 * organiser of the template.
 *
 * Locked (v1) templates keep the fallback and are left alone.
 */
export function copyFiscalOrganiserToTemplate(
    template: DocumentTemplate,
    organization: Organization,
): boolean {
    if (template.privateSettings.templateDefinition.type !== 'fiscal' || template.isLocked) {
        return false;
    }

    const company = organization.meta.companies[0] ?? null;
    const answers = template.settings.fieldAnswers;
    let changed = false;

    // Older templates stored the organiser in the fields that are replaced below: those certificates keep that organiser
    const legacyName = answers.get('organization.name');
    const legacyAddress = answers.get('organization.address');

    const add = (id: string, answer: RecordAnswer) => {
        if (answers.has(id)) {
            return;
        }
        answers.set(id, answer);
        changed = true;
    };

    add(
        FiscalOrganiserField.CompanyName,
        RecordTextAnswer.create({
            settings: getSettings(template, FiscalOrganiserField.CompanyName, RecordType.Text),
            value:
                legacyName instanceof RecordTextAnswer
                    ? legacyName.value
                    : company?.fullName || organization.name,
        }),
    );

    const companyNumber = company?.companyNumber || null;
    // The checkbox is only stored by the editor that no longer uses the fallback: a missing number is then intended
    if (companyNumber && !answers.has(FiscalOrganiserField.DeFactoAssociation)) {
        add(
            FiscalOrganiserField.CompanyNumber,
            RecordTextAnswer.create({
                settings: getSettings(
                    template,
                    FiscalOrganiserField.CompanyNumber,
                    RecordType.Text,
                ),
                value: companyNumber,
            }),
        );
    }

    add(
        FiscalOrganiserField.CompanyAddress,
        RecordAddressAnswer.create({
            settings: getSettings(
                template,
                FiscalOrganiserField.CompanyAddress,
                RecordType.Address,
            ),
            address:
                legacyAddress instanceof RecordAddressAnswer
                    ? legacyAddress.address
                    : (company?.address ?? organization.address),
        }),
    );

    const replacePlaceholders = (source: string) =>
        source
            .replace(/\borganization\.name\b/g, FiscalOrganiserField.CompanyName)
            .replace(/\borganization\.address\b/g, FiscalOrganiserField.CompanyAddress);

    const html = replacePlaceholders(template.html);
    if (html !== template.html) {
        template.html = html;
        changed = true;
    }

    const definition = template.privateSettings.templateDefinition;
    if (definition.xmlExport) {
        const xmlExport = replacePlaceholders(definition.xmlExport);
        if (xmlExport !== definition.xmlExport) {
            definition.xmlExport = xmlExport;
            changed = true;
        }
    }

    return changed;
}

export async function copyFiscalOrganiserToTemplates() {
    let updated = 0;

    const result = await SeedTools.loop({
        query: DocumentTemplate.select().where('isLocked', false),
        batchSize: 100,
        action: async (template) => {
            if (template.privateSettings.templateDefinition.type !== 'fiscal') {
                return;
            }
            const organization = await Organization.getByID(template.organizationId);
            if (!organization || !copyFiscalOrganiserToTemplate(template, organization)) {
                return;
            }
            await template.save({ skipMarkSaved: true, skipSendEvents: true });
            updated++;
        },
    });

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Copied the organiser to document templates',
        attributes: { count: updated, total: result.total },
    });
}

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    await copyFiscalOrganiserToTemplates();
});
