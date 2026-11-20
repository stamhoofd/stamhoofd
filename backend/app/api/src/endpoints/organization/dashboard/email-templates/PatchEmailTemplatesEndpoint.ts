import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArrayDecoder, patchObject, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { EmailTemplate, Group, Platform, Webshop } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    EmailTemplate as EmailTemplateStruct,
    validateEmailTranslations,
} from '@stamhoofd/structures';

import { Context } from '../../../../helpers/Context.js';

type Params = Record<string, never>;
type Body = PatchableArrayAutoEncoder<EmailTemplateStruct>;
type Query = undefined;

type ResponseBody = EmailTemplateStruct[];

export class PatchEmailTemplatesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new PatchableArrayDecoder(
        EmailTemplateStruct as Decoder<EmailTemplateStruct>,
        EmailTemplateStruct.patchType() as Decoder<AutoEncoderPatchType<EmailTemplateStruct>>,
        StringDecoder,
    );

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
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
        const templates: EmailTemplate[] = [];
        const platform = await Platform.getShared();

        // Get all patches
        for (const patch of request.body.getPatches()) {
            const template = await EmailTemplate.getByID(patch.id);
            if (
                !template ||
                !(await Context.auth.canAccessEmailTemplate(template, PermissionLevel.Write))
            ) {
                throw Context.auth.notFoundOrNoAccess($t('%ES'));
            }

            template.html = patch.html ?? template.html;
            template.subject = patch.subject ?? template.subject;
            template.text = patch.text ?? template.text;
            template.json = patch.json ?? template.json;
            template.translations = patchObject(template.translations, patch.translations);

            if (patch.language !== undefined) {
                template.language = patch.language;
            }

            if (patch.language !== undefined || patch.translations !== undefined) {
                validateEmailTranslations(template);
            }

            await template.save();

            templates.push(template);
        }

        for (const put of request.body.getPuts()) {
            const struct = put.put;

            if (
                organization &&
                !EmailTemplateStruct.allowOrganizationLevel(
                    struct.type,
                    organization,
                    await Platform.getShared(),
                )
            ) {
                throw Context.auth.error();
            }

            if (!organization && !EmailTemplateStruct.allowPlatformLevel(struct.type, platform)) {
                throw Context.auth.error();
            }

            const template = new EmailTemplate();
            template.id = struct.id;
            template.organizationId = organization?.id ?? null;
            template.webshopId = struct.webshopId;
            template.groupId = struct.groupId;

            if (struct.groupId) {
                const group = await Group.getByID(struct.groupId);
                if (!group || !(await Context.auth.canAccessGroup(group, PermissionLevel.Full))) {
                    throw Context.auth.error();
                }
                template.organizationId = group.organizationId;
            }

            if (struct.webshopId) {
                const webshop = await Webshop.getByID(struct.webshopId);
                if (
                    !webshop ||
                    !(await Context.auth.canAccessWebshop(webshop, PermissionLevel.Full))
                ) {
                    throw Context.auth.error();
                }
                template.organizationId = webshop.organizationId;
            }

            template.html = struct.html;
            template.subject = struct.subject;
            template.text = struct.text;
            template.json = struct.json;
            template.translations = struct.translations;
            template.language = struct.language;

            validateEmailTranslations(template);

            template.type = struct.type;

            // Check if valid + write permissions
            if (!(await Context.auth.canAccessEmailTemplate(template, PermissionLevel.Write))) {
                throw Context.auth.error($t('%ET'));
            }

            await template.save();

            templates.push(template);
        }

        for (const id of request.body.getDeletes()) {
            const template = await EmailTemplate.getByID(id);
            if (
                !template ||
                !(await Context.auth.canAccessEmailTemplate(template, PermissionLevel.Write))
            ) {
                throw Context.auth.notFoundOrNoAccess($t('%EU'));
            }

            await template.delete();
        }

        return new Response(templates.map((template) => EmailTemplateStruct.create(template)));
    }
}
