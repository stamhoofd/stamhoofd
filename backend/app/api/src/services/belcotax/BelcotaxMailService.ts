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

/**
 * Tells administrators what keeps certificates from reaching Belcotax. Each mail only goes out again when the number
 * of certificates it is about rises, so a problem that stays the same is mailed once. A refusal by Belcotax is not
 * mailed: it means our checks missed something, and the developers are told.
 */
export class BelcotaxMailService {
    static async mailProblems() {
        const templates = await this.getTemplates();
        await this.mailIncompleteDocuments(templates);
        await this.mailConnectionProblems(templates);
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

    /**
     * Pending and complete: what is sent once the connection works
     */
    private static async countWaiting(template: DocumentTemplate) {
        const pending = await Document.select()
            .where('templateId', template.id)
            .andWhere(Document.whereBelcotaxPending())
            .count();
        return pending - (await this.countIncomplete(template));
    }

    /**
     * What the submission leaves out because Belcotax would refuse it. Cancellations are sent whatever the status.
     */
    private static async countIncomplete(template: DocumentTemplate) {
        return await Document.select()
            .where('templateId', template.id)
            .andWhere(Document.whereBelcotaxPending())
            .andWhere('belcotaxExpectedHash', '!=', null)
            .andWhere('status', DocumentStatus.MissingData)
            .count();
    }

    private static async mailIncompleteDocuments(templates: DocumentTemplate[]) {
        for (const template of templates) {
            const count = await this.countIncomplete(template);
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
    private static async mailConnectionProblems(templates: DocumentTemplate[]) {
        const groups = new Map<string, ConnectionGroup>();
        for (const template of templates) {
            const connection = await BelcotaxConnection.getForTemplate(template);
            const companyNumber = FiscalOrganiser.getCompanyNumber(template.settings.fieldAnswers);
            const organizationId = companyNumber ? template.organizationId : null;
            const key =
                connection?.id ??
                (companyNumber ? `${template.organizationId}:${companyNumber}` : 'platform');

            const group = groups.get(key) ?? { connection, organizationId, templates: [] };
            groups.set(key, group);
            group.templates.push({ template, count: await this.countWaiting(template) });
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

    /**
     * A fiscal template that is still a draft when its income year is closed was not sent to anybody
     */
    static async mailDraftTemplate(template: DocumentTemplate) {
        const organization = await Organization.getByID(template.organizationId);
        if (!organization) {
            return;
        }
        await this.send(
            EmailTemplateType.BelcotaxDraftTemplate,
            await OrganizationAdminService.getAdminRecipients(organization),
            this.templateReplacements(organization, template),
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
