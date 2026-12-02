import {
    BelcotaxConnection,
    Document,
    DocumentTemplate,
    Organization,
    Platform,
    User,
} from '@stamhoofd/models';
import type { Recipient } from '@stamhoofd/structures';
import {
    appToUri,
    DocumentStatus,
    EmailTemplateType,
    FiscalOrganiser,
    Replacement,
} from '@stamhoofd/structures';
import { getBelcotaxCompanyNumber } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';

import { sendEmailTemplate } from '../../helpers/EmailBuilder.js';
import { OrganizationAdminService } from '../OrganizationAdminService.js';
import { BelcotaxDocumentStateService } from './BelcotaxDocumentStateService.js';
import { BelcotaxJsonlService } from './BelcotaxJsonlService.js';
import { BelcotaxSubmissionService } from './BelcotaxSubmissionService.js';

type ConnectionGroup = {
    connection: BelcotaxConnection | null;
    /**
     * Null for the connection of the platform
     */
    organizationId: string | null;
    templates: { template: DocumentTemplate; count: number }[];
};

type PendingCounts = {
    /**
     * Pending, complete and not refused before: what is sent once the connection works
     */
    waiting: number;
    /**
     * What the submission leaves out because Belcotax would refuse it: the incomplete certificates, or all of them
     * while answers of the template are missing. Cancellations are sent whatever the status.
     */
    incomplete: number;
};

/**
 * Tells administrators what keeps certificates from reaching Belcotax. Each mail only goes out again when the number
 * of certificates it is about rises, so a problem that stays the same is mailed once. A refusal by Belcotax is not
 * mailed: it means our checks missed something, and the developers are told.
 */
export class BelcotaxMailService {
    static async mailProblems() {
        const templates = await this.getTemplates();
        const counts = new Map<string, PendingCounts>();
        for (const template of templates) {
            counts.set(template.id, await this.countPending(template));
        }
        await this.mailIncompleteDocuments(templates, counts);
        await this.mailConnectionProblems(templates, counts);
    }

    private static async getTemplates() {
        const templates = (
            await DocumentTemplate.select()
                .where('year', BelcotaxJsonlService.supportedYears)
                .fetch()
        ).filter((t) => BelcotaxDocumentStateService.isSentToBelcotax(t));
        const enabled = await BelcotaxSubmissionService.getEnabledOrganizationIds(
            templates.map((t) => t.organizationId),
        );
        return templates.filter((t) => enabled.has(t.organizationId));
    }

    private static async countPending(template: DocumentTemplate): Promise<PendingCounts> {
        const templateIssues = BelcotaxJsonlService.getTemplateIssues({
            id: template.id,
            year: template.year,
            fieldAnswers: template.settings.fieldAnswers,
        });
        let waiting = 0;
        let incomplete = 0;
        for await (const pending of BelcotaxDocumentStateService.getPendingDocuments(template)) {
            for (const { document, expectedHash, refused } of pending) {
                if (
                    expectedHash !== null &&
                    (templateIssues.length > 0 || document.status === DocumentStatus.MissingData)
                ) {
                    incomplete++;
                } else if (!refused) {
                    waiting++;
                }
            }
        }
        return { waiting, incomplete };
    }

    private static async mailIncompleteDocuments(
        templates: DocumentTemplate[],
        counts: Map<string, PendingCounts>,
    ) {
        for (const template of templates) {
            const count = counts.get(template.id)!.incomplete;
            const mailed = template.belcotaxMailedProblemCount;
            if (count === 0) {
                if (mailed !== null) {
                    await this.store(template, 'belcotaxMailedProblemCount', null);
                }
                continue;
            }
            if (count <= (mailed ?? 0)) {
                continue;
            }

            const organization = await Organization.getByID(template.organizationId);
            if (organization) {
                await this.send(
                    EmailTemplateType.BelcotaxIncompleteDocuments,
                    await OrganizationAdminService.getAdminRecipients(organization),
                    [
                        ...this.templateReplacements(organization, template),
                        Replacement.create({ token: 'documentCount', value: count.toString() }),
                    ],
                );
            }
            await this.store(template, 'belcotaxMailedProblemCount', count);
        }
    }

    /**
     * One mail per connection, also when several templates wait for it. The count is kept per template, because a
     * missing connection has no row to keep it on.
     */
    private static async mailConnectionProblems(
        templates: DocumentTemplate[],
        counts: Map<string, PendingCounts>,
    ) {
        const groups = new Map<string, ConnectionGroup>();
        for (const template of templates) {
            const connection = await BelcotaxConnection.getForTemplate(template);
            const companyNumber = FiscalOrganiser.getCompanyNumber(template.settings.fieldAnswers);
            const organizationId = companyNumber ? template.organizationId : null;
            // Two spellings of one number are one missing connection
            const normalized = companyNumber
                ? (getBelcotaxCompanyNumber({ companyNumber }) ?? companyNumber)
                : null;
            const key =
                connection?.id ??
                (normalized ? `${template.organizationId}:${normalized}` : 'platform');

            const group = groups.get(key) ?? { connection, organizationId, templates: [] };
            groups.set(key, group);
            group.templates.push({ template, count: counts.get(template.id)!.waiting });
        }

        for (const group of groups.values()) {
            const working = group.connection !== null && !group.connection.hasAuthProblem;
            const count = group.templates.reduce((sum, t) => sum + t.count, 0);
            const mailed = group.templates.reduce(
                (sum, t) => sum + (t.template.belcotaxMailedConnectionProblemCount ?? 0),
                0,
            );

            if (working || count === 0) {
                for (const { template } of group.templates) {
                    if (template.belcotaxMailedConnectionProblemCount !== null) {
                        await this.store(template, 'belcotaxMailedConnectionProblemCount', null);
                    }
                }
                continue;
            }
            if (count <= mailed) {
                continue;
            }

            await this.mailConnectionProblem(group.organizationId, count);
            for (const { template, count } of group.templates) {
                await this.store(
                    template,
                    'belcotaxMailedConnectionProblemCount',
                    count === 0 ? null : count,
                );
            }
        }
    }

    private static async mailConnectionProblem(organizationId: string | null, count: number) {
        const documentCount = Replacement.create({
            token: 'documentCount',
            value: count.toString(),
        });

        if (organizationId === null) {
            const platform = await Platform.getSharedStruct();
            const admins = (await User.getPlatformAdmins({ verified: true })).filter(
                (u) => !!u.permissions?.forPlatform(platform, u.email)?.hasFullAccess(),
            );
            await this.send(
                EmailTemplateType.BelcotaxConnectionProblem,
                OrganizationAdminService.adminsToRecipients(admins),
                [
                    documentCount,
                    Replacement.create({ token: 'organizationName', value: platform.config.name }),
                    Replacement.create({
                        token: 'belcotaxSettingsUrl',
                        value: `https://${STAMHOOFD.domains.dashboard}/${appToUri('admin')}/instellingen/belcotax`,
                    }),
                ],
            );
            return;
        }

        const organization = await Organization.getByID(organizationId);
        if (!organization) {
            return;
        }
        await this.send(
            EmailTemplateType.BelcotaxConnectionProblem,
            await OrganizationAdminService.getAdminRecipients(organization),
            [
                documentCount,
                Replacement.create({ token: 'organizationName', value: organization.name }),
                Replacement.create({
                    token: 'belcotaxSettingsUrl',
                    value: organization.getBaseStructure().dashboardUrl + '/instellingen/belcotax',
                }),
            ],
        );
    }

    private static templateReplacements(organization: Organization, template: DocumentTemplate) {
        return [
            Replacement.create({ token: 'organizationName', value: organization.name }),
            Replacement.create({ token: 'documentTemplateName', value: template.settings.name }),
            Replacement.create({
                token: 'documentTemplateUrl',
                value: organization.getBaseStructure().dashboardUrl + '/documents/' + template.id,
            }),
        ];
    }

    private static async send(
        type: EmailTemplateType,
        recipients: Recipient[],
        replacements: Replacement[],
    ) {
        if (recipients.length === 0) {
            return;
        }
        await sendEmailTemplate(null, {
            template: { type },
            recipients,
            defaultReplacements: replacements,
            type: 'transactional',
        });
    }

    /**
     * Without save(): a locked template can not be saved, and its updatedAt should not change
     */
    private static async store(
        template: DocumentTemplate,
        column: 'belcotaxMailedProblemCount' | 'belcotaxMailedConnectionProblemCount',
        value: number | null,
    ) {
        await DocumentTemplate.update().set(column, value).where('id', template.id).update();
        template[column] = value;
        template.markSaved({ [column]: value });
    }
}
