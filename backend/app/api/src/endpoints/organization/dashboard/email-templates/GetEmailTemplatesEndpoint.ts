import type { Decoder } from '@stamhoofd/common-encoding';
import { AutoEncoder, EnumDecoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { EmailTemplate, Platform } from '@stamhoofd/models';
import { EmailTemplate as EmailTemplateStruct, EmailTemplateType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { SimpleError } from '@stamhoofd/common-errors';
import { StringArrayDecoder } from '../../../../decoders/StringArrayDecoder.js';
import { StringNullableDecoder } from '../../../../decoders/StringNullableDecoder.js';
import { Context } from '../../../../helpers/Context.js';

type Params = Record<string, never>;
type Body = undefined;

class Query extends AutoEncoder {
    @field({ decoder: new StringNullableDecoder(StringDecoder), optional: true, nullable: true })
    webshopId: string | null = null;

    @field({
        decoder: new StringNullableDecoder(new StringArrayDecoder(StringDecoder)),
        optional: true,
        nullable: true,
    })
    groupIds: string[] | null = null;

    @field({
        decoder: new StringNullableDecoder(
            new StringArrayDecoder(new EnumDecoder(EmailTemplateType)),
        ),
        optional: true,
        nullable: true,
    })
    types: EmailTemplateType[] | null = null;
}

type ResponseBody = EmailTemplateStruct[];

export class GetEmailTemplatesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = Query as Decoder<Query>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/email-templates', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        if (organization) {
            if (!(await Context.auth.canReadEmailTemplates(organization.id))) {
                throw Context.auth.error();
            }
        }

        if (request.query.types?.length === 0) {
            throw new SimpleError({
                code: 'empty_types',
                message: 'Types cannot be empty',
            });
        }

        const platform = await Platform.getShared();

        const types = (request.query.types ?? [...Object.values(EmailTemplateType)]).filter(
            (type) => {
                if (!organization) {
                    return EmailTemplateStruct.allowPlatformLevel(type, platform);
                }
                return EmailTemplateStruct.allowOrganizationLevel(type, organization, platform);
            },
        );

        if (types.length === 0) {
            throw new SimpleError({
                code: 'empty_types',
                message: 'Types after filtering allowed types is empty',
            });
        }

        const templates = organization
            ? await EmailTemplate.where({
                  organizationId: organization.id,
                  webshopId: request.query.webshopId ?? null,
                  groupId: request.query.groupIds
                      ? { sign: 'IN', value: request.query.groupIds }
                      : null,
                  type: { sign: 'IN', value: types },
              })
            : // Required for event emails when logged in as the platform admin
              request.query.webshopId || request.query.groupIds
              ? await EmailTemplate.where({
                    webshopId: request.query.webshopId ?? null,
                    groupId: request.query.groupIds
                        ? { sign: 'IN', value: request.query.groupIds }
                        : null,
                    type: { sign: 'IN', value: types },
                })
              : [];

        const defaultTemplateTypes = organization
            ? types.filter((type) => !EmailTemplateStruct.isSavedEmail(type))
            : types;
        const defaultTemplates =
            defaultTemplateTypes.length === 0
                ? []
                : await EmailTemplate.where({
                      organizationId: null,
                      type: {
                          sign: 'IN',
                          value: defaultTemplateTypes,
                      },
                  });

        if (
            organization &&
            defaultTemplateTypes.length > 0 &&
            (request.query.webshopId || request.query.groupIds)
        ) {
            const orgDefaults = await EmailTemplate.where({
                organizationId: organization.id,
                webshopId: null,
                groupId: null,
                type: {
                    sign: 'IN',
                    value: defaultTemplateTypes,
                },
            });

            defaultTemplates.unshift(...orgDefaults);
        }

        const allTemplates: EmailTemplate[] = [];
        const allCandidates = templates.concat(defaultTemplates);

        const groupIds = Formatter.uniqueArray(
            allCandidates.map((t) => t.groupId).filter((id): id is string => id !== null),
        );
        if (groupIds.length > 0) {
            await Context.auth.getGroups(groupIds);
        }

        for (const template of allCandidates) {
            if (await Context.auth.canAccessEmailTemplate(template)) {
                allTemplates.push(template);
            }
        }

        return new Response(allTemplates.map((template) => EmailTemplateStruct.create(template)));
    }
}
