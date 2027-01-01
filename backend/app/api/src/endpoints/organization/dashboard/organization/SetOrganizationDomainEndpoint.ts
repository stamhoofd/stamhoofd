import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { reportException, SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import type { Organization } from '@stamhoofd/models';
import type { Organization as OrganizationStruct } from '@stamhoofd/structures';
import { DNSRecord, DNSRecordType, OrganizationDomains } from '@stamhoofd/structures';
import NodeRSA from 'node-rsa';

import { Formatter } from '@stamhoofd/utility';
import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { OrganizationDNSService } from '../../../../services/OrganizationDNSService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = OrganizationDomains;
type ResponseBody = OrganizationStruct;

/**
 * One endpoint to create, patch and delete groups. Usefull because on organization setup, we need to create multiple groups at once. Also, sometimes we need to link values and update multiple groups at once
 */

export class SetOrganizationDomainEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = OrganizationDomains as Decoder<OrganizationDomains>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/organization/domain', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.canManageOrganizationDomain(organization.id))) {
            throw Context.auth.error();
        }

        if (request.body.shareMailDomain) {
            if (!Context.auth.canShareMailDomains()) {
                throw Context.auth.error();
            }
            Context.assertNotImpersonating();
        }

        const errors = new SimpleErrors();

        let registerDomain = request.body.registerDomain?.toLowerCase() ?? null;
        if (
            registerDomain !== null &&
            (await OrganizationDNSService.isRegisterDomainUsedByOther(organization, registerDomain))
        ) {
            // The domain can still be used for emails, only the registration portal can't be shared
            registerDomain = null;
        }

        // check if changed
        if (
            (organization.privateMeta.pendingRegisterDomain ?? organization.registerDomain) !==
                registerDomain || // changed register domain
            (organization.privateMeta.pendingMailDomain ?? organization.privateMeta.mailDomain) !==
                request.body.mailDomain || // changed pending domain
            request.body.shareMailDomain
        ) {
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Domains changed' });

            // Validate domains

            if (
                registerDomain !== null &&
                !registerDomain.match(/^(?:[a-z0-9-]+\.)?(?:[a-z0-9-]+\.)?[a-z0-9-]+\.[a-z]+$/i)
            ) {
                throw new SimpleError({
                    code: 'invalid_domain',
                    message: 'registerDomain is invalid',
                    human: $t('%Ec'),
                    field: 'registerDomain',
                });
            }

            if (
                request.body.mailDomain !== null &&
                !request.body.mailDomain.match(/^(?:[a-z0-9-]+\.)?[a-z0-9-]+\.[a-z]+$/i)
            ) {
                throw new SimpleError({
                    code: 'invalid_domain',
                    message: 'mailDomain is invalid',
                    human: $t('%Ed'),
                    field: 'mailDomain',
                });
            }

            let mailDomainOwner: Organization | null = null;
            if (request.body.shareMailDomain && request.body.mailDomain !== null) {
                mailDomainOwner = await OrganizationDNSService.getMailDomainOwner(
                    organization,
                    request.body.mailDomain.toLowerCase(),
                );

                if (!mailDomainOwner) {
                    throw new SimpleError({
                        code: 'mail_domain_not_used',
                        message: 'No other organization uses this mail domain',
                        human: $t(
                            'Er is geen andere vereniging die al e-mails verstuurt vanaf deze domeinnaam',
                        ),
                        field: 'mailDomain',
                    });
                }
            }

            const oldMailDomain = organization.privateMeta.mailDomain;

            organization.privateMeta.pendingRegisterDomain = registerDomain;
            organization.privateMeta.pendingMailDomain =
                request.body.mailDomain?.toLowerCase() ?? null;

            // We don't keep the current register domain because we have no way to validate the old DNS-records
            if (
                organization.privateMeta.pendingRegisterDomain === null ||
                organization.registerDomain !== organization.privateMeta.pendingRegisterDomain
            ) {
                organization.registerDomain = null;
            }

            // We don't keep the current mail domain because we have no way to validate the old DNS-records
            if (
                organization.privateMeta.pendingMailDomain === null ||
                organization.privateMeta.mailDomain !== organization.privateMeta.pendingMailDomain
            ) {
                organization.privateMeta.mailDomain = null;
            }

            // Always temporary disable mail domain until validated
            organization.privateMeta.mailDomainActive = false;

            // Reset notification counters
            organization.serverMeta.DNSRecordWarningCount = 0;
            organization.serverMeta.firstInvalidDNSRecords = undefined;
            organization.serverMeta.didSendDomainSetupMail = false;

            // Generate new DNS-records
            organization.privateMeta.dnsRecords = [];

            if (
                organization.serverMeta.sharedDKIMKeyDomain !== null &&
                organization.serverMeta.sharedDKIMKeyDomain !==
                    organization.privateMeta.pendingMailDomain
            ) {
                // The DKIM record has to prove that this organization controls the domain, and a shared key can't do that
                organization.serverMeta.privateDKIMKey = undefined;
                organization.serverMeta.publicDKIMKey = undefined;
                organization.serverMeta.sharedDKIMKeyDomain = null;
            }

            if (mailDomainOwner) {
                OrganizationDNSService.copyMailDomainSettings(mailDomainOwner, organization);
            } else if (organization.privateMeta.pendingMailDomain !== null) {
                const defaultFromDomain =
                    Formatter.slug(STAMHOOFD.platformName) +
                    '.' +
                    organization.privateMeta.pendingMailDomain;
                if (
                    organization.privateMeta.pendingRegisterDomain === null ||
                    !organization.privateMeta.pendingRegisterDomain.endsWith(
                        '.' + organization.privateMeta.pendingMailDomain,
                    )
                ) {
                    // We set a custom domainname for webshops already
                    // This is not used at this moment
                    organization.privateMeta.mailFromDomain = defaultFromDomain;
                } else {
                    // CNAME domain: for SPF + MX + A record
                    organization.privateMeta.mailFromDomain =
                        organization.privateMeta.pendingRegisterDomain;
                }

                if (
                    organization.privateMeta.mailFromDomain !==
                    organization.privateMeta.pendingRegisterDomain
                ) {
                    organization.privateMeta.dnsRecords.push(
                        DNSRecord.create({
                            type: DNSRecordType.CNAME,
                            name: organization.privateMeta.mailFromDomain + '.',
                            // Use shops for mail domain, to allow reuse
                            value:
                                (STAMHOOFD.domains.webshopCname ??
                                    STAMHOOFD.domains.registrationCname[
                                        organization.address.country
                                    ] ??
                                    STAMHOOFD.domains.registrationCname['']) + '.',
                        }),
                    );

                    if (
                        STAMHOOFD.domains.registration &&
                        organization.privateMeta.pendingRegisterDomain
                    ) {
                        organization.privateMeta.dnsRecords.push(
                            OrganizationDNSService.createRegistrationRecord(
                                organization,
                                organization.privateMeta.pendingRegisterDomain,
                            ),
                        );
                    }
                } else {
                    organization.privateMeta.dnsRecords.push(
                        OrganizationDNSService.createRegistrationRecord(
                            organization,
                            organization.privateMeta.mailFromDomain,
                        ),
                    );
                }

                let priv: string;
                let pub: string;

                if (
                    !organization.serverMeta.privateDKIMKey ||
                    !organization.serverMeta.publicDKIMKey
                ) {
                    const key = new NodeRSA({ b: request.body.useDkim1024bit ? 1024 : 2048 });
                    const privArr = (key.exportKey('private') as string).split('\n');
                    priv = privArr.splice(1, privArr.length - 2).join('');

                    const pubArr = (key.exportKey('public') as string).split('\n');
                    pub = pubArr.splice(1, pubArr.length - 2).join('');

                    organization.serverMeta.privateDKIMKey = priv;
                    organization.serverMeta.publicDKIMKey = pub;
                } else {
                    priv = organization.serverMeta.privateDKIMKey;
                    pub = organization.serverMeta.publicDKIMKey;
                }

                // DKIM records
                organization.privateMeta.dnsRecords.push(
                    DNSRecord.create({
                        type: DNSRecordType.TXT,
                        name:
                            Formatter.slug(STAMHOOFD.platformName) +
                            '._domainkey.' +
                            organization.privateMeta.pendingMailDomain +
                            '.',
                        value: 'v=DKIM1; k=rsa; p=' + pub + '',
                    }),
                );

                // DMARC records
                organization.privateMeta.dnsRecords.push(
                    DNSRecord.create({
                        type: DNSRecordType.TXT,
                        name: '_dmarc.' + organization.privateMeta.pendingMailDomain + '.',
                        value: 'v=DMARC1; p=quarantine; pct=100; sp=quarantine; aspf=r; adkim=r;',
                        description: $t('%Ee'),
                        optional: true,
                    }),
                );
            } else {
                if (oldMailDomain) {
                    OrganizationDNSService.deleteAWSMailIdenitity(
                        organization,
                        oldMailDomain,
                    ).catch((error) => {
                        void reportException({
                            error,
                            boundary: 'backend.dns.update_domain_settings',
                            logger,
                            body: 'Failed to update organization domain settings',
                        });
                    });
                }

                if (
                    organization.serverMeta.privateDKIMKey &&
                    organization.serverMeta.publicDKIMKey
                ) {
                    // Delete keys if mail domain is deleted -> to allow new keys
                    organization.serverMeta.privateDKIMKey = undefined;
                    organization.serverMeta.publicDKIMKey = undefined;
                }
            }

            await organization.save();
        } else {
            // Validate DNS-records if not empty
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Validating domains' });
            await OrganizationDNSService.updateDNSRecords(organization);
        }

        logger.emit({
            body: 'Updated organization domain settings',
            severityNumber: SeverityNumber.INFO,
        });

        errors.throwIfNotEmpty();
        return new Response(await AuthenticatedStructures.organization(organization));
    }
}
