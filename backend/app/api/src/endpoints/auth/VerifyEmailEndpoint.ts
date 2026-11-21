import { logs } from '@opentelemetry/api';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import type { Organization } from '@stamhoofd/models';
import { EmailVerificationCode, User, RateLimiter } from '@stamhoofd/models';
import { UserService } from '@stamhoofd/models/services/UserService.js';
import {
    EmailTemplateType,
    Recipient,
    Replacement,
    SessionLoginMethod,
    Token as TokenStruct,
    VerifyEmailRequest,
} from '@stamhoofd/structures';

import { Context } from '../../helpers/Context.js';
import { sendEmailTemplate } from '../../helpers/EmailBuilder.js';
import { TwoFactorHelper } from '../../helpers/TwoFactorHelper.js';
import { BalanceItemService } from '../../services/BalanceItemService.js';
import { SessionService } from '../../services/SessionService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = VerifyEmailRequest;
type ResponseBody = TokenStruct;

/**
 * Guesses against a single code are capped on the code itself
 * (EmailVerificationCode.MAX_TRIES); this caps the attempts from one address across codes.
 */
export const verifyEmailIPLimiter = new RateLimiter({
    limits: [
        {
            limit: 60,
            duration: 15 * 60 * 1000,
        },
        {
            limit: 200,
            duration: 60 * 60 * 1000,
        },
    ],
});

export class VerifyEmailEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = VerifyEmailRequest as Decoder<VerifyEmailRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/verify-email', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope({
            willAuthenticate: false,
        });

        verifyEmailIPLimiter.track(request.request.getIP());

        if (!request.body.token) {
            throw new SimpleError({
                statusCode: 400,
                code: 'missing_field',
                field: 'token',
                message: 'Token field missing in request',
            });
        }

        if (!request.body.code) {
            throw new SimpleError({
                statusCode: 400,
                code: 'missing_field',
                field: 'code',
                message: 'Code field missing in request',
            });
        }

        // Read the (optional) session of the caller before consuming the code: a user that
        // is already signed in is verifying a new email address from their account
        // settings, and already passed their second factor for that session.
        const authenticatedUser = await Context.optionalAuthenticatedUser();

        const code = await EmailVerificationCode.verify(
            organization?.id ?? null,
            request.body.token,
            request.body.code,
        );

        if (!code) {
            throw new SimpleError({
                code: 'invalid_code',
                message: 'This code is invalid',
                human: $t('%DN'),
                statusCode: 400,
            });
        }

        const user = code.userId ? await User.getByID(code.userId) : undefined;

        if (
            !user ||
            (user.organizationId !== null && user.organizationId !== (organization?.id ?? null))
        ) {
            throw new SimpleError({
                code: 'invalid_code',
                message: 'This code is invalid',
                human: $t('%DN'),
                statusCode: 400,
            });
        }

        const previousEmail = user.email;

        if (user.email !== code.email) {
            const other = await User.getForAuthentication(user.organizationId, code.email, {
                allowWithoutAccount: true,
            });

            if (other) {
                // Opening the link only proves control over the mailbox, which may belong to someone
                // who never asked for this change. Only placeholder users without an account are merged.
                if (other.hasAccount()) {
                    throw new SimpleError({
                        code: 'email_in_use',
                        message: 'This e-mail is already in use by another account',
                        human: $t('%Ztr'),
                        statusCode: 400,
                    });
                }

                // Delete the placeholder user, but merge data
                await UserService.merge(user, other);
                if (user.organizationId) {
                    BalanceItemService.scheduleUserUpdate(user.organizationId, user.id);
                }
            }

            // change user email
            user.email = code.email;

            // If already in use: will fail, so will verification
        }

        user.verified = true;

        try {
            await user.save();
        } catch (e) {
            // Duplicate key probably
            if (e.code && e.code == 'ER_DUP_ENTRY') {
                throw new SimpleError({
                    code: 'email_in_use',
                    message: 'This e-mail is already in use, we cannot set it',
                    human: $t('%DO', { email: code.email, contactEmail: request.$t('%2a') }),
                });
            }
            throw e;
        }

        if (previousEmail !== user.email) {
            // Only the new mailbox saw this change coming: it asked for the link and it got
            // it. Tell the address that is left behind too, so a takeover of the account
            // cannot pass unnoticed by the person who still reads the old mailbox.
            this.sendEmailChangedNotification(user, previousEmail, organization).catch((error) => {
                void reportException({
                    error,
                    boundary: 'backend.auth.notify_previous_email_address',
                    logger,
                    body: 'Failed to notify the previous address of an email change',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            });
        }

        // Verifying an email is a single primary credential: if this user already has a
        // second factor (or must enroll one), don't hand out a session without it. Unless
        // the request already comes from a session of that same user (changing your email
        // address while signed in): the second factor was checked when it was created.
        if (authenticatedUser?.id !== user.id) {
            await TwoFactorHelper.assertSecondFactorOrThrow(
                user,
                organization,
                request.request.getVersion(),
                { loginMethod: SessionLoginMethod.Email, i18n: request.i18n },
            );
        }

        const token = await SessionService.createSession(user, {
            loginMethod: SessionLoginMethod.Email,
        });
        await user.markActive();

        const st = new TokenStruct(token);
        return new Response(st);
    }

    private async sendEmailChangedNotification(
        user: User,
        previousEmail: string,
        organization: Organization | null,
    ) {
        await sendEmailTemplate(organization, {
            recipients: [
                Recipient.create({
                    firstName: user.firstName,
                    lastName: user.lastName,
                    email: previousEmail,
                    language: user.language,
                    replacements: [
                        Replacement.create({
                            token: 'newEmail',
                            value: user.email,
                        }),
                    ],
                }),
            ],
            template: {
                type: EmailTemplateType.EmailChangedNotification,
            },
            type: 'transactional',
        });
    }
}
