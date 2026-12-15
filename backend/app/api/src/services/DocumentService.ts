import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Model } from '@stamhoofd/node-database';
import type { PlainObject } from '@stamhoofd/common-encoding';
import type {
    MemberWithRegistrations,
    RegistrationWithMember,
} from '@stamhoofd/models/models/Member.js';
import { DocumentTemplate } from '@stamhoofd/models/models/DocumentTemplate.js';
import { Group } from '@stamhoofd/models/models/Group.js';
import type { Document } from '@stamhoofd/models/models/Document.js';
import { Member } from '@stamhoofd/models/models/Member.js';
import { Registration } from '@stamhoofd/models/models/Registration.js';
import { Formatter } from '@stamhoofd/utility';

const logger = logs.getLogger('@stamhoofd/backend');

function getGroupFieldsAffectingDocuments(group: Group): PlainObject {
    return {
        type: group.type,
        startDate: group.settings.startDate.getTime(),
        endDate: group.settings.endDate.getTime(),
        name: group.settings.name.toString(),
    };
}

export class DocumentService {
    static async updateData(document: Document): Promise<void> {
        if (document.isLocked) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Document is locked, skipping update',
            });
            return;
        }

        const template = await DocumentTemplate.getByID(document.templateId);
        if (!template) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'No template, skipping update',
            });
            return;
        }

        if (!template.updatesEnabled || template.deletedAt) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'No updates enabled when updating document',
            });
            // Keep the document's answers when template updates are disabled.
            await template.updateDocumentWithAnswers(document, document.data.fieldAnswers);
            return;
        }

        if (!document.registrationId) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'No registration id when updating document',
            });
            await template.updateDocumentWithAnswers(document, document.data.fieldAnswers);
            return;
        }

        const registration = await Registration.getByID(document.registrationId);
        if (!registration) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'No registration when updating document',
            });
            await template.updateDocumentWithAnswers(document, document.data.fieldAnswers);
            return;
        }

        const [loadedRegistration] = await Member.loadMembersForRegistrations([registration]);
        await template.updateDocumentFor(document, loadedRegistration);
    }

    static async updateForMember(memberOrId: string | Member | MemberWithRegistrations) {
        try {
            logger.emit({
                severityNumber: SeverityNumber.DEBUG,
                body: 'Updating documents for member',
            });
            const member =
                typeof memberOrId === 'string' ? await Member.getByID(memberOrId) : memberOrId;
            if (member) {
                const [loadedMember] = await Member.loadRegistrations([member]);
                const organizationIds = Formatter.uniqueArray(
                    loadedMember.registrations.map((r) => r.organizationId),
                );
                for (const organizationId of organizationIds) {
                    await this.updateForRegistrations(
                        loadedMember.registrations
                            .filter(
                                (r) =>
                                    r.registeredAt &&
                                    r.deactivatedAt === null &&
                                    r.organizationId === organizationId,
                            )
                            .map((r) => r.id),
                        organizationId,
                    );
                }
            }
        } catch (e) {
            void reportException('backend.document.update_member', e);
            logger.emit({
                body: 'Failed to update documents for member',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }

    static async updateForRegistration(registration: RegistrationWithMember) {
        try {
            logger.emit({
                severityNumber: SeverityNumber.DEBUG,
                body: 'Updating documents for registration',
            });
            const templates = await DocumentTemplate.where({
                updatesEnabled: 1,
                isLocked: 0,
                deletedAt: null,
                organizationId: registration.organizationId,
            });

            for (const template of templates) {
                await template.updateForRegistration(registration);
            }
        } catch (e) {
            void reportException('backend.document.update_registration', e);
            logger.emit({
                body: 'Failed to update documents for registration',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }

    static async updateForRegistrations(
        registrationIds: string[] | Registration[],
        organizationId: string,
    ) {
        if (!registrationIds.length) {
            return;
        }
        try {
            logger.emit({
                severityNumber: SeverityNumber.DEBUG,
                body: 'Updating documents for updateForRegistrations',
            });
            const templates = await DocumentTemplate.where({
                updatesEnabled: 1,
                isLocked: 0,
                deletedAt: null,
                organizationId,
            });

            if (templates.length) {
                const registrations =
                    registrationIds.length === 0 || typeof registrationIds[0] !== 'string'
                        ? (registrationIds as Registration[])
                        : await Member.getRegistrationWithMembersByIDs(registrationIds as string[]);
                const loadedRegistrations = await Member.loadMembersForRegistrations(registrations);

                for (const template of templates) {
                    await template.updateForRegistrations(loadedRegistrations);
                }
            }
        } catch (e) {
            void reportException('backend.document.update_registrations', e);
            logger.emit({
                body: 'Failed to update documents for registrations',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }

    static async updateForGroup(groupId: string, organizationId: string) {
        try {
            logger.emit({
                severityNumber: SeverityNumber.DEBUG,
                body: 'Updating documents for group',
            });
            const templates = await DocumentTemplate.where({
                updatesEnabled: 1,
                isLocked: 0,
                deletedAt: null,
                organizationId,
            });

            if (templates.length) {
                const registrations = await Member.getRegistrationWithMembersForGroup(groupId);

                for (const template of templates) {
                    await template.updateForRegistrations(registrations);
                }
            }
        } catch (e) {
            void reportException('backend.document.update_group', e);
            logger.emit({
                body: 'Failed to update documents for group',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }

    static listening = false;

    static listen() {
        if (this.listening) {
            return;
        }
        this.listening = true;
        Model.modelEventBus.addListener(this, async (event) => {
            try {
                if (
                    event.model instanceof Group &&
                    event.type === 'updated' &&
                    event.changedFields.settings &&
                    !event.model.deletedAt
                ) {
                    const oldModel = event.getOldModel() as Group;
                    const oldFields = getGroupFieldsAffectingDocuments(oldModel);
                    const newFields = getGroupFieldsAffectingDocuments(event.model);

                    if (JSON.stringify(oldFields) === JSON.stringify(newFields)) {
                        return;
                    }

                    // If a group is changed - update the documents for it
                    await DocumentService.updateForGroup(
                        event.model.id,
                        event.model.organizationId,
                    );
                }
            } catch (e) {
                void reportException('backend.document.handle_group_change', e);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Failed to update documents after group change',
                });
            }
        });
    }
}
