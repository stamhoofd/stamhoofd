import { Migration } from '@stamhoofd/node-database';
import { Document, DocumentTemplate, getTaxDependentDebtors, Member } from '@stamhoofd/models';
import { DocumentStatus } from '@stamhoofd/structures';
import { FiscalDocumentYearHelper } from '@stamhoofd/utility';

import { SeedTools } from '../helpers/SeedTools.js';

/**
 * A rebuild requires the number of a debtor the family chose, see buildAnswers. Certificates stored before did not keep
 * that on their answer, so it comes from the parents of the member, the same way a rebuild finds the debtor.
 */
function needsDebtorNumber(
    template: DocumentTemplate,
    document: Document,
    member: Member | undefined,
) {
    if (!member || !template.hasDebtorFields()) {
        return false;
    }
    const debtors = getTaxDependentDebtors(member.details.parents);
    const debtor = debtors.find((d) => d.debtor.id === document.parentId) ?? debtors[0];
    return debtor?.missingData ?? false;
}

/**
 * The same rule as a rebuild: the answers of the template replace the copies in the document. Clones, because the
 * check replaces the settings of the answers and the content of the document must not change.
 */
function getRecheckedStatus(
    template: DocumentTemplate,
    document: Document,
    member: Member | undefined,
): DocumentStatus {
    const answers = new Map(
        [...document.data.fieldAnswers, ...template.settings.fieldAnswers].map(
            ([id, answer]) => [id, answer.clone()] as const,
        ),
    );
    const debtorNumber = answers.get('debtor.nationalRegisterNumber');
    // A rebuild keeps an answer that was reviewed (edited by hand) instead of the built one
    if (debtorNumber && !debtorNumber.reviewedAt && needsDebtorNumber(template, document, member)) {
        debtorNumber.settings = debtorNumber.settings.patch({ required: true });
    }
    if (!template.areAnswersComplete(answers)) {
        return DocumentStatus.MissingData;
    }
    return document.status === DocumentStatus.MissingData ? template.status : document.status;
}

/**
 * Fiscal certificates from 2026 are also incomplete when Belcotax would refuse them, but a certificate only gets that
 * check when it is built or edited again. Certificates that existed before would stay complete and never reach
 * Belcotax, so only their status is checked again.
 *
 * Deleted and locked templates and locked documents are never changed. Templates without automatic changes are
 * included: their certificates are still sent to Belcotax, and editing one of them applies the same rule.
 */
export async function recheckFiscalCertificates() {
    let updated = 0;
    const helper = new FiscalDocumentYearHelper();

    await SeedTools.loop({
        query: DocumentTemplate.select()
            .where('year', '>=', 2026)
            .andWhere('deletedAt', null)
            .andWhere('isLocked', false),
        batchSize: 100,
        action: async (template) => {
            if (
                template.privateSettings.templateDefinition.type !== 'fiscal' ||
                helper.isXmlExportSupported(template.year)
            ) {
                return;
            }
            await SeedTools.loopBatched({
                query: Document.select()
                    .where('templateId', template.id)
                    .andWhere('isLocked', false)
                    .andWhere('status', '!=', DocumentStatus.Deleted),
                batchSize: 100,
                batchAction: async (documents) => {
                    const memberIds = [
                        ...new Set(documents.flatMap((d) => (d.memberId ? [d.memberId] : []))),
                    ];
                    const members = memberIds.length > 0 ? await Member.getByIDs(...memberIds) : [];
                    for (const document of documents) {
                        const member = members.find((m) => m.id === document.memberId);
                        const status = getRecheckedStatus(template, document, member);
                        if (status === document.status) {
                            continue;
                        }
                        // Without save(): the content and updatedAt of the certificate stay the same
                        await Document.update()
                            .set('status', status)
                            .where('id', document.id)
                            .update();
                        updated++;
                    }
                },
            });
        },
    });

    Migration.output.log(
        'Checked the status of fiscal certificates again: ' + updated + ' changed',
    );
}

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        Migration.output.log('skipped in tests');
        return;
    }

    await recheckFiscalCertificates();
});
