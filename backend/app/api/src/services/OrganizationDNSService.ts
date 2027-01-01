import { logs, SeverityNumber } from '@opentelemetry/api';
import type { GetEmailIdentityCommandOutput } from '@aws-sdk/client-sesv2';
import {
    CreateEmailIdentityCommand,
    DeleteEmailIdentityCommand,
    GetEmailIdentityCommand,
    NotFoundException,
    PutEmailIdentityFeedbackAttributesCommand,
    PutEmailIdentityMailFromAttributesCommand,
    SESv2Client,
} from '@aws-sdk/client-sesv2';
import { reportException } from '@stamhoofd/common-errors';
import { Organization } from '@stamhoofd/models';
import { validateDNSRecords } from '@stamhoofd/models/helpers/DNSValidator.js';
import {
    DNSRecord,
    DNSRecordStatus,
    DNSRecordType,
    EmailTemplateType,
} from '@stamhoofd/structures';
import { SQL } from '@stamhoofd/node-sql';
import { Formatter } from '@stamhoofd/utility';
import { OrganizationEmailService } from './OrganizationEmailService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export class OrganizationDNSService {
    /**
     * Organizations can share a mail domain, but a register domain can only point to one organization.
     */
    static async isRegisterDomainUsedByOther(organization: Organization, registerDomain: string) {
        const existing = await Organization.getByRegisterDomain(registerDomain);
        return existing !== undefined && existing.id !== organization.id;
    }

    /**
     * The other organization that sends emails from this domain. Its last DNS check was valid, so the DNS records of the
     * domain contain its DKIM key.
     */
    static async getMailDomainOwner(
        organization: Organization,
        mailDomain: string,
    ): Promise<Organization | null> {
        const organizations = await Organization.select()
            .where(SQL.jsonValue(SQL.column('privateMeta'), '$.value.mailDomain'), mailDomain)
            .where('id', '!=', organization.id)
            .orderBy('createdAt', 'ASC')
            .fetch();

        const withKey = organizations.filter(
            (o) => o.serverMeta.privateDKIMKey && o.serverMeta.publicDKIMKey,
        );
        return withKey.find((o) => o.privateMeta.mailDomainActive) ?? withKey[0] ?? null;
    }

    static createRegistrationRecord(organization: Organization, domain: string): DNSRecord {
        return DNSRecord.create({
            type: DNSRecordType.CNAME,
            name: domain + '.',
            value:
                (STAMHOOFD.domains.registrationCname[organization.address.country] ??
                    STAMHOOFD.domains.registrationCname['']) + '.',
        });
    }

    /**
     * A domain has one DKIM record and one identity in AWS, so organizations that share it need the same key, MAIL FROM
     * domain and DNS records.
     */
    static copyMailDomainSettings(owner: Organization, organization: Organization) {
        organization.serverMeta.privateDKIMKey = owner.serverMeta.privateDKIMKey;
        organization.serverMeta.publicDKIMKey = owner.serverMeta.publicDKIMKey;
        organization.serverMeta.sharedDKIMKeyDomain = organization.privateMeta.pendingMailDomain;

        const { mailFromDomain, dnsRecords } = owner.privateMeta;
        organization.privateMeta.mailFromDomain = mailFromDomain;

        // The registration portal of the owner can have its own record, which is not needed for emails
        const ownerRegisterDomain = owner.privateMeta.pendingRegisterDomain ?? owner.registerDomain;
        organization.privateMeta.dnsRecords = dnsRecords
            .filter((r) => r.name !== ownerRegisterDomain + '.' || r.name === mailFromDomain + '.')
            .map((r) =>
                DNSRecord.create({
                    type: r.type,
                    name: r.name,
                    value: r.value,
                    description: r.description,
                    optional: r.optional,
                }),
            );

        const { pendingRegisterDomain } = organization.privateMeta;
        if (
            STAMHOOFD.domains.registration &&
            pendingRegisterDomain !== null &&
            pendingRegisterDomain !== mailFromDomain
        ) {
            organization.privateMeta.dnsRecords.push(
                this.createRegistrationRecord(organization, pendingRegisterDomain),
            );
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Shared the mail domain of another organization',
            attributes: { mailDomainOwnerId: owner.id },
        });
    }

    private static async clearUsedPendingRegisterDomain(organization: Organization) {
        const { pendingRegisterDomain, mailFromDomain } = organization.privateMeta;
        if (
            pendingRegisterDomain === null ||
            !(await this.isRegisterDomainUsedByOther(organization, pendingRegisterDomain))
        ) {
            return;
        }

        organization.privateMeta.pendingRegisterDomain = null;

        // The mail domain can still need the same record
        if (mailFromDomain !== pendingRegisterDomain) {
            organization.privateMeta.dnsRecords = organization.privateMeta.dnsRecords.filter(
                (r) => r.name !== pendingRegisterDomain + '.',
            );
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Cleared pending register domain because another organization uses it',
        });
    }

    static async updateDNSRecords(organization: Organization) {
        await this.clearUsedPendingRegisterDomain(organization);

        // Check initial status
        let isValidRecords = true;
        for (const record of organization.privateMeta.dnsRecords) {
            if (record.status !== DNSRecordStatus.Valid) {
                isValidRecords = false;
            }
        }

        const { allValid } = await validateDNSRecords(organization.privateMeta.dnsRecords);

        if (organization.registerDomain ?? organization.privateMeta.pendingRegisterDomain) {
            const registerDomainRecord =
                (organization.privateMeta.pendingRegisterDomain ?? organization.registerDomain) +
                '.';
            const records = organization.privateMeta.dnsRecords.filter(
                (r) => r.name === registerDomainRecord,
            );
            const areRegisterDomainRecordsValid =
                records.length === 0 || records.every((r) => r.status === DNSRecordStatus.Valid);

            if (areRegisterDomainRecordsValid) {
                // We can setup the register domain if needed
                if (organization.privateMeta.pendingRegisterDomain !== null) {
                    organization.registerDomain = organization.privateMeta.pendingRegisterDomain;
                    organization.privateMeta.pendingRegisterDomain = null;

                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: 'Set organization registration domain',
                    });
                }
            } else {
                // Clear register domain
                if (organization.registerDomain) {
                    // We need to clear it, to prevent sending e-mails with invalid links
                    organization.privateMeta.pendingRegisterDomain =
                        organization.privateMeta.pendingRegisterDomain ??
                        organization.registerDomain;
                    organization.registerDomain = null;

                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: 'Cleared register domain for because of invalid non txt records',
                    });
                }
            }
        }

        if (allValid) {
            if (organization.privateMeta.pendingMailDomain !== null) {
                organization.privateMeta.mailDomain = organization.privateMeta.pendingMailDomain;
                organization.privateMeta.pendingMailDomain = null;
            }

            const wasUnstable = organization.serverMeta.isDNSUnstable;
            organization.serverMeta.markDNSValid();

            const didSendDomainSetupMail = organization.serverMeta.didSendDomainSetupMail;
            const didSendWarning = organization.serverMeta.DNSRecordWarningCount > 0;
            organization.serverMeta.DNSRecordWarningCount = 0;

            const wasActive = organization.privateMeta.mailDomainActive;
            await this.updateAWSMailIdenitity(organization);

            // yay! Do not Save until after doing AWS changes
            await organization.save();

            if (wasUnstable && !organization.serverMeta.isDNSUnstable) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Organization DNS settings became stable',
                });

                await OrganizationEmailService.sendEmailTemplate(organization, {
                    type: EmailTemplateType.OrganizationStableDNS,
                    bcc: true,
                });
            } else if (
                !wasActive &&
                organization.privateMeta.mailDomainActive &&
                (!didSendDomainSetupMail || didSendWarning) &&
                !organization.serverMeta.isDNSUnstable
            ) {
                organization.serverMeta.didSendDomainSetupMail = true;
                await organization.save();

                if (!didSendDomainSetupMail) {
                    await OrganizationEmailService.sendEmailTemplate(organization, {
                        type: EmailTemplateType.OrganizationDNSSetupComplete,
                    });
                } else {
                    await OrganizationEmailService.sendEmailTemplate(organization, {
                        type: EmailTemplateType.OrganizationValidDNS,
                    });
                }
            }
        } else {
            // DNS settings gone broken
            if (organization.privateMeta.mailDomain) {
                organization.privateMeta.pendingMailDomain =
                    organization.privateMeta.pendingMailDomain ??
                    organization.privateMeta.mailDomain;
                organization.privateMeta.mailDomain = null;
            }

            const wasDNSUnstable = organization.serverMeta.isDNSUnstable;

            organization.serverMeta.markDNSFailure();

            // disable AWS emails
            organization.privateMeta.mailDomainActive = false;

            // save
            await organization.save();

            if (!wasDNSUnstable && organization.serverMeta.isDNSUnstable) {
                // DNS became instable
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Organization DNS settings became unstable',
                });

                await OrganizationEmailService.sendEmailTemplate(organization, {
                    type: EmailTemplateType.OrganizationUnstableDNS,
                    bcc: true,
                });
            } else if (
                !organization.serverMeta.isDNSUnstable &&
                organization.serverMeta.didSendDomainSetupMail &&
                organization.serverMeta.DNSRecordWarningCount == 0
            ) {
                organization.serverMeta.DNSRecordWarningCount += 1;
                await organization.save();

                await OrganizationEmailService.sendEmailTemplate(organization, {
                    type: EmailTemplateType.OrganizationInvalidDNS,
                });
            }
        }
    }

    static get forbiddenEmailDomains() {
        return [
            STAMHOOFD.domains.dashboard,
            ...Object.values(STAMHOOFD.domains.defaultBroadcastEmail ?? {}),
            ...Object.values(STAMHOOFD.domains.defaultTransactionalEmail ?? {}),
        ];
    }

    static async deleteAWSMailIdenitity(organization: Organization, mailDomain: string) {
        // Protect specific domain names
        if (this.forbiddenEmailDomains.includes(mailDomain.toLowerCase())) {
            return;
        }

        if (STAMHOOFD.environment !== 'production') {
            // Temporary ignore this
            return;
        }

        if (await this.getMailDomainOwner(organization, mailDomain)) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Skipping deletion of an AWS mail identity that another organization uses',
            });
            return;
        }

        const client = new SESv2Client({});

        // Check if mail identitiy already exists..
        try {
            const cmd = new GetEmailIdentityCommand({
                EmailIdentity: mailDomain,
            });
            const result = await client.send(cmd);

            if (result.VerifiedForSendingStatus === true) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Skipping deletion of a verified AWS mail identity that might be shared',
                });
                return;
            }

            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Deleting AWS mail identity',
            });

            const deleteCmd = new DeleteEmailIdentityCommand({
                EmailIdentity: mailDomain,
            });

            await client.send(deleteCmd);
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Deleted AWS mail identity' });
        } catch (e) {
            const missingIdentity = e instanceof NotFoundException;
            if (missingIdentity) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Failed to delete AWS mail identity',
                });
            } else {
                void reportException({
                    error: e,
                    boundary: 'backend.dns.delete_mail_identity',
                    logger,
                    body: 'Failed to delete AWS mail identity',
                });
            }
        }
    }

    /**
     * Create or update the AWS mail idenitiy and also update the active state of the mailDomain
     */
    static async updateAWSMailIdenitity(organization: Organization) {
        if (organization.privateMeta.mailDomain === null) {
            return;
        }

        // Protect specific domain names
        if (
            [
                'stamhoofd.be',
                'stamhoofd.nl',
                'stamhoofd.shop',
                'stamhoofd.app',
                'stamhoofd.email',
            ].includes(organization.privateMeta.mailDomain)
        ) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Tried to validate AWS mail identity with protected domains @',
            });
            organization.privateMeta.mailDomainActive = false;
            return;
        }

        if (STAMHOOFD.environment !== 'production') {
            // Temporary ignore this
            organization.privateMeta.mailDomainActive = true;
            return;
        }

        const client = new SESv2Client({});
        const expectedConfigurationSetName = Formatter.slug(STAMHOOFD.platformName + '-domains');

        // Check if mail identitiy already exists..
        let exists = false;
        let existing: GetEmailIdentityCommandOutput | undefined = undefined;
        try {
            const cmd = new GetEmailIdentityCommand({
                EmailIdentity: organization.privateMeta.mailDomain,
            });

            existing = await client.send(cmd);
            exists = true;

            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'AWS mail idenitiy exists already: just checking the verification status in AWS @',
            });

            if (existing.ConfigurationSetName !== expectedConfigurationSetName) {
                // Not allowed to use this identity
                organization.privateMeta.mailDomainActive = false;
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Organization is not allowed to use email identity @ , got',
                });
                return;
            }

            organization.privateMeta.mailDomainActive = existing.VerifiedForSendingStatus ?? false;

            if (existing.VerifiedForSendingStatus !== true) {
                logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Not validated @' });
            }

            if (
                existing.VerifiedForSendingStatus !== true &&
                existing.DkimAttributes?.Status === 'FAILED'
            ) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'AWS failed to verify DKIM records. Triggering a forced recheck @',
                });

                const deleteCmd = new DeleteEmailIdentityCommand({
                    EmailIdentity: organization.privateMeta.mailDomain,
                });
                await client.send(deleteCmd);

                // Recreate it immediately
                exists = false;
            }
        } catch (e) {
            const missingIdentity = e instanceof NotFoundException;
            if (missingIdentity) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Failed to verify AWS mail identity',
                });
            } else {
                void reportException({
                    error: e,
                    boundary: 'backend.dns.verify_mail_identity',
                    logger,
                    body: 'Failed to verify AWS mail identity',
                });
            }
        }

        if (!exists) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Creating email identity in AWS SES',
            });

            const cmd = new CreateEmailIdentityCommand({
                EmailIdentity: organization.privateMeta.mailDomain,
                ConfigurationSetName: expectedConfigurationSetName,
                DkimSigningAttributes: {
                    DomainSigningPrivateKey: organization.serverMeta.privateDKIMKey!,
                    DomainSigningSelector: Formatter.slug(STAMHOOFD.platformName),
                },
                Tags: [
                    {
                        Key: 'OrganizationId',
                        Value: organization.id,
                    },
                    {
                        Key: 'Environment',
                        Value: STAMHOOFD.environment ?? 'Unknown',
                    },
                ],
            });

            const result = await client.send(cmd);
            organization.privateMeta.mailDomainActive = result.VerifiedForSendingStatus ?? false;

            // Disable email forwarding of bounces and complaints
            // We handle this now with the configuration set
            const putFeedbackCmd = new PutEmailIdentityFeedbackAttributesCommand({
                EmailIdentity: organization.privateMeta.mailDomain,
                EmailForwardingEnabled: false,
            });

            await client.send(putFeedbackCmd);
        }

        if (
            organization.privateMeta.mailFromDomain &&
            (!exists ||
                (existing &&
                    (!existing.MailFromAttributes ||
                        (existing.MailFromAttributes.MailFromDomain !==
                            organization.privateMeta.mailFromDomain &&
                            // Organizations that share a domain would keep replacing the MAIL FROM domain of each other
                            !(await this.getMailDomainOwner(
                                organization,
                                organization.privateMeta.mailDomain,
                            ))))))
        ) {
            // Also set a from domain, to fix SPF
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Setting AWS MAIL FROM domain',
            });

            const cmd = new PutEmailIdentityMailFromAttributesCommand({
                EmailIdentity: organization.privateMeta.mailDomain,
                BehaviorOnMxFailure: 'USE_DEFAULT_VALUE',
                MailFromDomain: organization.privateMeta.mailFromDomain,
            });

            await client.send(cmd);
        }
    }
}
