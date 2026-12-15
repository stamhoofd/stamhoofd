import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { Organization, STPackage, User } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import {
    EmailTemplateType,
    Organization as OrganizationStruct,
    Recipient,
    Replacement,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { getEmailTemplate, sendEmailTemplate } from '../helpers/EmailBuilder.js';
import { OrganizationAdminService } from './OrganizationAdminService.js';
import { OrganizationAnonymizationService } from './OrganizationAnonymizationService.js';

const logger = logs.getLogger('@stamhoofd/backend');

const day = 24 * 60 * 60 * 1000;

/**
 * Terminates organizations that have been inactive for 2 years, after announcing it to their administrators,
 * and anonymizes terminated organizations.
 */
export class OrganizationTerminationService {
    /**
     * Time between the announcement and the termination.
     */
    static readonly noticeDays = 31;

    /**
     * Time between the termination and the anonymization. The data has to be gone within 2 months.
     */
    static readonly anonymizeAfterDays = OrganizationStruct.defaultAnonymizeAfterDays;

    /**
     * Limits the amount of announcements we send per run.
     */
    static readonly maxNoticesPerRun = 50;

    /**
     * We didn't reliably store when a user was last active before this date.
     */
    static readonly activityTrackedSince = new Date('2026-08-01T00:00:00Z');

    /**
     * An organization is active when it has a running package or when one of its administrators signed in.
     */
    static async isActiveSince(organization: Organization, since: Date): Promise<boolean> {
        if (organization.createdAt > since) {
            return true;
        }

        const runningPackage = await STPackage.select()
            .where('organizationId', organization.id)
            .where('validAt', '!=', null)
            .where(SQL.where('removeAt', null).or('removeAt', '>', since))
            .first(false);

        if (runningPackage) {
            return true;
        }

        const admins = await User.select()
            .where('organizationId', organization.id)
            .where('permissions', '!=', null)
            .fetch();

        return admins.some((admin) => this.getLastActiveAt(admin) > since);
    }

    private static getLastActiveAt(user: User): Date {
        if (user.lastActiveAt) {
            return user.lastActiveAt;
        }

        // Unknown: assume the user was active until we started tracking it
        return user.createdAt > this.activityTrackedSince
            ? user.createdAt
            : this.activityTrackedSince;
    }

    /**
     * A dry run only logs which organizations it would announce, terminate and anonymize.
     */
    static async run(now = new Date(), options: { dryRun?: boolean } = {}) {
        if (STAMHOOFD.userMode !== 'organization') {
            // An inactive organization of a platform is archived, not terminated
            return;
        }

        // A failure in one step should not delay the other steps until the next day
        for (const step of [
            () => this.sendInactivityNotices(now, options),
            () => this.terminateInactiveOrganizations(now, options),
            () => this.anonymizeTerminatedOrganizations(now, options),
        ]) {
            try {
                await step();
            } catch (e) {
                void reportException('backend.organization.sweep_terminations', e);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Failed to handle inactive or terminated organizations',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            }
        }
    }

    static async sendInactivityNotices(now: Date, options: { dryRun?: boolean } = {}) {
        const template = await getEmailTemplate({
            type: EmailTemplateType.OrganizationInactivityNotice,
        });
        if (!template) {
            // Never terminate an organization without being able to announce it
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Skipped inactivity notices: the email template is missing',
            });
            return;
        }

        const twoYearsAgo = new Date(now);
        twoYearsAgo.setFullYear(twoYearsAgo.getFullYear() - 2);
        let sent = 0;

        for await (const organization of Organization.select()
            .where('active', true)
            .where('inactivityNoticeAt', null)
            .where('createdAt', '<', twoYearsAgo)
            .all()) {
            try {
                if (
                    (await this.isActiveSince(organization, twoYearsAgo)) ||
                    (await OrganizationAnonymizationService.isSeller(organization))
                ) {
                    continue;
                }

                if (options.dryRun) {
                    // Not limited per run: the log shows every organization that would get one
                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: '[Dry run] Would send inactivity notice to organization',
                    });
                    continue;
                }

                await this.sendInactivityNotice(organization, now);
                sent++;
            } catch (e) {
                void reportException('backend.organization.send_inactivity_notice', e);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Failed to send inactivity notice',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
                continue;
            }

            if (sent >= this.maxNoticesPerRun) {
                break;
            }
        }
    }

    static async sendInactivityNotice(organization: Organization, now: Date) {
        const terminationDate = new Date(now.getTime() + this.noticeDays * day);
        const admins = await OrganizationAdminService.getFullAdmins(organization);
        if (admins.length === 0) {
            // Nobody to tell: the termination continues
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'No administrators to notify for organization',
            });
        }

        await sendEmailTemplate(null, {
            template: {
                type: EmailTemplateType.OrganizationInactivityNotice,
            },
            recipients: admins.map((admin) =>
                Recipient.create({
                    firstName: admin.firstName,
                    lastName: admin.lastName,
                    email: admin.email,
                    language: admin.language,
                    replacements: [
                        Replacement.create({
                            token: 'organizationName',
                            value: organization.name,
                        }),
                        Replacement.create({
                            token: 'terminationDate',
                            value: Formatter.date(terminationDate),
                        }),
                    ],
                }),
            ),
            type: 'transactional',
            fromStamhoofd: true,
        });

        organization.inactivityNoticeAt = now;
        await organization.save();
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Sent inactivity notice to organization',
        });
    }

    static async terminateInactiveOrganizations(now: Date, options: { dryRun?: boolean } = {}) {
        const noticeBefore = new Date(now.getTime() - this.noticeDays * day);

        for await (const organization of Organization.select()
            .where('active', true)
            .where('inactivityNoticeAt', '!=', null)
            .all()) {
            if (!organization.inactivityNoticeAt) {
                continue;
            }

            try {
                if (await this.isActiveSince(organization, organization.inactivityNoticeAt)) {
                    // Active again: the termination is cancelled
                    organization.inactivityNoticeAt = null;
                    await organization.save();
                    continue;
                }

                if (organization.inactivityNoticeAt <= noticeBefore) {
                    if (options.dryRun) {
                        logger.emit({
                            severityNumber: SeverityNumber.INFO,
                            body: '[Dry run] Would terminate organization',
                        });
                        continue;
                    }
                    await this.terminate(organization, now);
                }
            } catch (e) {
                void reportException('backend.organization.terminate', e);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Failed to terminate organization',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            }
        }
    }

    static async terminate(organization: Organization, now = new Date()) {
        organization.active = false;
        organization.anonymizeAfter = new Date(now.getTime() + this.anonymizeAfterDays * day);
        await organization.save();
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Terminated organization',
        });
    }

    static async anonymizeTerminatedOrganizations(now: Date, options: { dryRun?: boolean } = {}) {
        for await (const organization of Organization.select()
            .where('active', false)
            .where('anonymizedAt', null)
            .where('anonymizeAfter', '<=', now)
            .all()) {
            try {
                // The organization can be activated again while earlier organizations were anonymized
                const current = await Organization.getByID(organization.id);
                if (
                    !current ||
                    current.active ||
                    current.anonymizedAt ||
                    !current.anonymizeAfter ||
                    current.anonymizeAfter > now
                ) {
                    continue;
                }

                if (await OrganizationAnonymizationService.isSeller(current)) {
                    // Its bookkeeping with other organizations is kept
                    continue;
                }

                if (options.dryRun) {
                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: '[Dry run] Would anonymize organization',
                    });
                    continue;
                }

                await OrganizationAnonymizationService.anonymize(current);
            } catch (e) {
                void reportException('backend.organization.anonymize', e);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Failed to anonymize organization',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            }
        }
    }
}
