import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { Email, Platform } from '@stamhoofd/models';
import type { EmailPreview } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    EmailRecipientsStatus,
    EmailStatus,
    Email as EmailStruct,
    validateEmailTranslations,
} from '@stamhoofd/structures';

import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { AutoEncoder, BooleanDecoder, field, patchObject } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Context } from '../../../helpers/Context.js';
import { EmailPreviewService } from '../../../services/EmailPreviewService.js';
import { EmailSendService } from '../../../services/EmailSendService.js';

type Params = { id: string };
class Query extends AutoEncoder {
    /**
     * Send the email without an unsubscribe button. Only for admins with full access to the platform.
     */
    @field({ decoder: BooleanDecoder, defaultValue: () => false })
    allowMissingUnsubscribeButton: boolean;
}
type Body = AutoEncoderPatchType<EmailStruct>;
type ResponseBody = EmailPreview;

export class PatchEmailEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = EmailStruct.patchType() as Decoder<AutoEncoderPatchType<EmailStruct>>;
    queryDecoder = Query as Decoder<Query>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/email/@id', { id: String });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.canReadEmails(organization))) {
            // Fast fail before query
            throw Context.auth.error();
        }

        const model = await Email.getByID(request.params.id);
        if (!model || model.organizationId !== (organization?.id ?? null)) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Email not found',
                human: $t('%DR'),
                statusCode: 404,
            });
        }

        if (!(await Context.auth.canAccessEmail(model, PermissionLevel.Write))) {
            throw Context.auth.error();
        }

        if (request.query.allowMissingUnsubscribeButton && !Context.auth.hasPlatformFullAccess()) {
            throw Context.auth.error();
        }

        let rebuild = false;

        if (request.body.subject !== undefined) {
            model.subject = request.body.subject;
        }

        if (request.body.senderId !== undefined) {
            const list = organization
                ? organization.privateMeta.emails
                : (await Platform.getShared()).privateConfig.emails;
            const sender = list.find((e) => e.id === request.body.senderId);
            if (sender) {
                if (!(await Context.auth.canSendEmailsFrom(organization, sender.id))) {
                    throw Context.auth.error({
                        message: 'Cannot send emails from this sender',
                        human: $t('%1Cw'),
                    });
                }
                model.senderId = sender.id;
                model.fromAddress = sender.email;
                model.fromName = sender.name;

                // Check if we still have write access to the email
                if (!(await Context.auth.canAccessEmail(model, PermissionLevel.Write))) {
                    throw Context.auth.error();
                }
            } else {
                throw new SimpleError({
                    code: 'invalid_sender',
                    message: 'Sender not found',
                    human: $t('%1Cx'),
                    statusCode: 400,
                });
            }
        } else if (model.senderId) {
            // Update data, to avoid sending from an old address
            const list = organization
                ? organization.privateMeta.emails
                : (await Platform.getShared()).privateConfig.emails;
            const sender = list.find((e) => e.id === model.senderId);
            if (sender) {
                model.fromAddress = sender.email;
                model.fromName = sender.name;
            } else {
                throw new SimpleError({
                    code: 'invalid_sender',
                    message: 'Sender not found',
                    human: $t('%1Cy'),
                    statusCode: 400,
                });
            }
        }

        if (request.body.html !== undefined) {
            model.html = request.body.html;
        }

        if (request.body.text !== undefined) {
            model.text = request.body.text;
        }

        if (request.body.json !== undefined) {
            model.json = request.body.json;
        }

        if (request.body.translations !== undefined) {
            const lang = [...model.translations.keys()];
            model.translations = patchObject(model.translations, request.body.translations);
            const after = [...model.translations.keys()];

            if (JSON.stringify(lang.sort()) && JSON.stringify(after.sort())) {
                rebuild = true;
            }
        }

        if (request.body.language !== undefined) {
            model.language = request.body.language;
            rebuild = true;
        }

        if (request.body.translations !== undefined || request.body.language !== undefined) {
            validateEmailTranslations(model);
        }

        if (request.body.recipientFilter) {
            if (model.status !== EmailStatus.Draft) {
                throw new SimpleError({
                    code: 'not_draft',
                    message: 'Email is not a draft',
                    human: $t('%1Dy'),
                    statusCode: 400,
                });
            }

            if (model.recipientsStatus === EmailRecipientsStatus.Created) {
                throw new SimpleError({
                    code: 'already_created',
                    message: 'Recipients already created',
                    human: $t('%1Ko'),
                    statusCode: 400,
                });
            }

            model.recipientFilter = patchObject(
                model.recipientFilter,
                request.body.recipientFilter,
            );
            rebuild = true;
        }

        if (request.body.sendAsEmail !== undefined) {
            if (model.status !== EmailStatus.Draft) {
                throw new SimpleError({
                    code: 'not_draft',
                    message: 'Email is not a draft',
                    human: $t('%1Dz'),
                    statusCode: 400,
                });
            }

            model.sendAsEmail = request.body.sendAsEmail ?? true;
        }

        if (request.body.showInMemberPortal !== undefined) {
            model.showInMemberPortal = request.body.showInMemberPortal ?? false;

            if (model.showInMemberPortal) {
                if (!model.recipientFilter.canShowInMemberPortal) {
                    model.showInMemberPortal = false;
                }
            }
        }

        // Attachments
        if (request.body.attachments !== undefined) {
            model.attachments = patchObject(model.attachments, request.body.attachments);
            model.validateAttachments();
        }

        if (request.body.deletedAt !== undefined) {
            if (!(await Context.auth.canAccessEmail(model, PermissionLevel.Full))) {
                throw Context.auth.error();
            }
            model.deletedAt = request.body.deletedAt;
        }

        const contentChanged =
            request.body.html !== undefined ||
            request.body.text !== undefined ||
            // Always defined in a patch, but empty without changes
            !!request.body.translations?.size;
        if (contentChanged && !Context.auth.hasPlatformFullAccess()) {
            // The platform admin approved the previous content
            model.allowMissingUnsubscribeButton = false;
        }

        const shouldSend =
            request.body.status === EmailStatus.Sending ||
            request.body.status === EmailStatus.Sent ||
            request.body.status === EmailStatus.Queued;

        if (shouldSend) {
            // Check before saving, so a refused request does not change anything
            model.allowMissingUnsubscribeButton = request.query.allowMissingUnsubscribeButton;
            model.throwIfNoUnsubscribeButton();
        }

        await model.save();

        if (rebuild) {
            await EmailSendService.buildExampleRecipient(model);
            await model.updateCount();
        }

        if (shouldSend) {
            if (!(await Context.auth.canSendEmail(model))) {
                throw Context.auth.error({
                    message: 'Cannot send emails from this sender',
                    human: $t('%1Cw'),
                });
            }

            // Preview the sending status
            await EmailSendService.queueForSending(model);
        }

        return new Response(
            await EmailPreviewService.getPreviewStructure(model, { allLanguages: true }),
        );
    }
}
