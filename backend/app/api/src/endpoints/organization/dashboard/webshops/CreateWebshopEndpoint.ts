import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { Webshop } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    PrivateWebshop,
    ResourcePermissions,
    Version,
    WebshopPrivateMetaData,
} from '@stamhoofd/structures';
import { Formatter, isReservedWebshopPathSegment } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

import { Context } from '../../../../helpers/Context.js';
import {
    sanitizeRichText,
    sanitizeTranslatedRichText,
} from '../../../../helpers/RichTextSanitizer.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = PrivateWebshop;
type ResponseBody = PrivateWebshop;

/**
 * One endpoint to create, patch and delete groups. Usefull because on organization setup, we need to create multiple groups at once. Also, sometimes we need to link values and update multiple groups at once
 */

export class CreateWebshopEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = PrivateWebshop as Decoder<PrivateWebshop>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/webshop', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        const { user } = await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (!(await Context.auth.canCreateWebshops(organization.id))) {
            throw Context.auth.error($t('%FH'));
        }
        Context.assertNotImpersonating(); // authorId would be wrong

        const errors = new SimpleErrors();

        const webshop = new Webshop();

        webshop.id = uuidv4();
        webshop.meta = request.body.meta;
        sanitizeTranslatedRichText(webshop.meta.description);
        webshop.meta.domainActive = false;

        // Only Stamhoofd staff can disable service fees (also prevents copying the setting when duplicating a webshop)
        if (
            webshop.meta.noServiceFees &&
            !(user.email.endsWith('@stamhoofd.be') || user.email.endsWith('@stamhoofd.nl'))
        ) {
            webshop.meta.noServiceFees = false;
        }
        webshop.privateMeta = request.body.privateMeta;
        webshop.products = request.body.products;
        for (const product of webshop.products) {
            sanitizeRichText(product.description);
        }
        webshop.categories = request.body.categories;
        webshop.organizationId = organization.id;
        webshop.privateMeta.authorId = user.id;
        webshop.privateMeta.dnsRecords = [];
        let updateDNS = false;

        // Check if we can decide the domain
        if (!request.body.domain && !request.body.domainUri) {
            const webshops = await Webshop.where({
                organizationId: organization.id,
                domain: {
                    value: null,
                    sign: '!=',
                },
                domainUri: {
                    value: '',
                    sign: '!=',
                },
            });

            const counters = new Map<string, number>();
            for (const webshop of webshops) {
                if (!webshop.domain || !webshop.meta.domainActive) {
                    continue;
                }
                const count = (counters.get(webshop.domain) ?? 0) + 1;
                counters.set(webshop.domain, count);
            }

            if (counters.size > 0) {
                const maxDomain = [...counters.entries()].reduce((a, e) =>
                    e[1] > a[1] ? e : a,
                )[0];
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Choosing default domain for new webshop',
                });

                webshop.domain = maxDomain;
                webshop.domainUri = Formatter.slug(webshop.meta.name);
                webshop.privateMeta.dnsRecords = WebshopPrivateMetaData.buildDNSRecords(maxDomain);
                await this.checkDomainUri(webshop);
                updateDNS = true;
            }
        } else {
            if (request.body.domain) {
                const cleaned = request.body.domain.toLowerCase().replace(/[^a-z0-9-.]/gi, '');

                if (cleaned.length < 4 || !cleaned.includes('.')) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Invalid domain',
                        human: $t('%FN'),
                        field: 'customUrl',
                    });
                }

                // A domain with a webshop of another organization is refused, unless this organization already has an active webshop on it.
                // That exception keeps a few existing, legitimately shared domains working, and is where per-organization
                // domain verification (a DNS token per organization) can later allow sharing. Until then, support can add an
                // organization to a shared domain by setting `domain` and `meta.domainActive` on one of its webshops in the database.
                if (
                    !(await Webshop.isDomainUsed(cleaned, {
                        organizationId: organization.id,
                        active: true,
                    })) &&
                    (await Webshop.isDomainUsed(cleaned, {
                        otherThanOrganizationId: organization.id,
                    }))
                ) {
                    throw new SimpleError({
                        code: 'domain_already_used',
                        message: 'This domain is already used by another organization',
                        human: $t('%FM'),
                        statusCode: 400,
                    });
                }

                webshop.domain = cleaned;

                if (request.body.domainUri) {
                    webshop.domainUri = Formatter.slug(request.body.domainUri);
                }

                webshop.privateMeta.dnsRecords = WebshopPrivateMetaData.buildDNSRecords(cleaned);
                await this.checkDomainUri(webshop);
                updateDNS = true;
            }
        }

        webshop.uri =
            request.body.uri.length > 0
                ? Formatter.slug(request.body.uri)
                : Formatter.slug(webshop.meta.name);

        // Check if this uri is inique
        let original = webshop.uri;
        const possibleSuffixes = [
            new Date().getFullYear().toString(),
            Formatter.slug(organization.uri),
        ];

        // Remove possible suffices from original
        for (const suffix of possibleSuffixes) {
            if (original.endsWith('-' + suffix)) {
                original = original.slice(0, -suffix.length - 1);
            }
        }

        let tried = 0;
        while (
            webshop.uri.length > 100 ||
            isReservedWebshopPathSegment(webshop.uri) ||
            (await Webshop.getByURI(webshop.uri)) !== undefined
        ) {
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Webshop already exists' });

            let suffix = '';
            if (tried < possibleSuffixes.length) {
                suffix = '-' + possibleSuffixes[tried];
            } else if (tried > 9) {
                suffix = '-' + Math.floor(Math.random() * 100000);
            } else {
                suffix = '-' + (tried - possibleSuffixes.length + 2);
            }

            webshop.uri = original.slice(0, 100 - suffix.length) + suffix;

            tried++;
            if (tried > 15) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Failed to generate unique webshop uri',
                });

                throw new SimpleError({
                    code: 'failed_to_generate_unique_uri',
                    message: 'Failed to generate unique uri',
                    human: $t('%FI'),
                    statusCode: 500,
                });
            }
        }

        if (!(await Context.auth.canAccessWebshop(webshop, PermissionLevel.Full))) {
            // Create a temporary permission role for this user
            const organizationPermissions = user.permissions?.organizationPermissions?.get(
                organization.id,
            );
            if (!organizationPermissions) {
                throw new Error('Unexpected missing permissions');
            }
            const resourcePermissions = ResourcePermissions.create({
                resourceName: webshop.meta.name,
                level: PermissionLevel.Full,
            });
            const patch = resourcePermissions.createInsertPatch(
                PermissionsResourceType.Webshops,
                webshop.id,
                organizationPermissions,
            );
            user.permissions!.organizationPermissions.set(
                organization.id,
                organizationPermissions.patch(patch),
            );
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Automatically granted author full permissions to resource',
            });
            await user.save();
        }

        // Verify if we have full access
        if (!(await Context.auth.canAccessWebshop(webshop, PermissionLevel.Full))) {
            throw new SimpleError({
                code: 'missing_permissions',
                message:
                    'You cannot create a webshop without having full permissions on the created webshop',
                human: $t('%FJ'),
            });
        }

        await webshop.save();

        if (updateDNS) {
            await webshop.updateDNSRecords();
        }

        errors.throwIfNotEmpty();
        return new Response(PrivateWebshop.create(webshop));
    }

    async checkDomainUri(webshop: Webshop) {
        if (!webshop.domain) {
            return;
        }
        // Check if this uri is inique
        const original = webshop.domainUri ? webshop.domainUri + '-' : '';
        const possibleSuffixes = [new Date().getFullYear().toString()];
        let tried = 0;
        while (
            (webshop.domainUri && isReservedWebshopPathSegment(webshop.domainUri)) ||
            (await Webshop.getByDomain(webshop.domain, webshop.domainUri)) !== undefined
        ) {
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Webshop already exists' });

            if (tried < possibleSuffixes.length) {
                webshop.domainUri = original + possibleSuffixes[tried];
            } else if (tried > 9) {
                webshop.domainUri = original + Math.floor(Math.random() * 100000);
            } else {
                webshop.domainUri = original + (tried - possibleSuffixes.length + 2);
            }

            tried++;

            if (tried > 15) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Failed to generate unique webshop domainUri',
                });

                throw new SimpleError({
                    code: 'failed_to_generate_unique_domainUri',
                    message: 'Failed to generate unique domainUri',
                    human: $t('%FI'),
                    statusCode: 500,
                });
            }
        }
    }
}
