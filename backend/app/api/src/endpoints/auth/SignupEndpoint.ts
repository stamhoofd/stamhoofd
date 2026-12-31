import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import {
    EmailVerificationCode,
    PasswordToken,
    Platform,
    User,
    RateLimiter,
} from '@stamhoofd/models';
import { sendEmailTemplate } from '../../helpers/EmailBuilder.js';
import {
    EmailTemplateType,
    LoginMethod,
    NewUser,
    Recipient,
    Replacement,
    SignupResponse,
} from '@stamhoofd/structures';

import { canSendAuthEmail } from '../../helpers/AuthEmailRateLimiter.js';
import { Context } from '../../helpers/Context.js';
import { PasswordForgotService } from '../../services/PasswordForgotService.js';
import { VerificationCodeService } from '../../services/VerificationCodeService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = NewUser;
type ResponseBody = SignupResponse;

/**
 * Bounds the accounts, and with that the verification emails, one address can create.
 * A school or event shares one address, so this is as high as the limit of /verify-email.
 */
export const signupIPLimiter = new RateLimiter({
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

/**
 * Signing up with an address that already has an account emails that account, so cap it
 * per mailbox.
 */
export const signupEmailLimiter = new RateLimiter({
    limits: [
        {
            limit: 3,
            duration: 10 * 60 * 1000,
        },
        {
            limit: 10,
            duration: 60 * 60 * 1000,
        },
    ],
});

export class SignupEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = NewUser as Decoder<NewUser>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/sign-up', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setUserOrganizationScope({ willAuthenticate: false });

        signupIPLimiter.track(request.request.getIP());
        signupEmailLimiter.track(request.body.email.toLowerCase());

        if (!organization) {
            if (STAMHOOFD.userMode === 'organization') {
                // Not supported for now
                throw new SimpleError({
                    code: 'not_supported',
                    message: 'This platform does not support password login',
                    human: $t('%D7'),
                    statusCode: 400,
                });
            }

            const platform = await Platform.getShared();
            if (!platform.config.loginMethods.has(LoginMethod.Password)) {
                throw new SimpleError({
                    code: 'not_supported',
                    message: 'This platform does not support password login',
                    human: $t('%D7'),
                    statusCode: 400,
                });
            }
        }

        const u = await User.getForRegister(organization?.id ?? null, request.body.email);

        // Don't optimize. Always run two queries atm.
        let user = u ? undefined : await User.register(organization, request.body);

        let sendCode = true;

        if (!user) {
            if (!u) {
                // Fail silently because user did exist, and we don't want to expose that the user doesn't exists
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Registration failed without an existing user',
                });

                throw new SimpleError({
                    code: 'unexpected_error',
                    message: 'Something went wrong',
                    human: $t('%DM'),
                    statusCode: 500,
                });
            }

            user = u;

            if (u.hasAccount()) {
                // Don't send the code
                sendCode = false;

                // Hash and discard, so this branch costs the same as the branches that store the hash
                await User.hash(request.body.password);

                // We don't await this block to avoid user enumeration attack using request response time
                (async () => {
                    if (!(await canSendAuthEmail(user.email))) {
                        return;
                    }

                    // Send an e-mail to say you already have an account + follow password forgot flow
                    const recoveryUrl = await PasswordForgotService.getPasswordRecoveryUrl(
                        user,
                        organization,
                        request.i18n,
                    );

                    // Create e-mail builder
                    await sendEmailTemplate(organization, {
                        recipients: [
                            Recipient.create({
                                firstName: user.firstName,
                                lastName: user.lastName,
                                email: request.body.email,
                                language: user.language,
                                replacements: [
                                    Replacement.create({
                                        token: 'resetUrl',
                                        value: recoveryUrl,
                                    }),
                                ],
                            }),
                        ],
                        template: {
                            type: EmailTemplateType.SignupAlreadyHasAccount,
                        },
                        type: 'transactional',
                    });
                })().catch((error) => {
                    void reportException({
                        error,
                        boundary: 'backend.auth.send_signup_notification',
                        logger,
                        body: 'Failed to send signup notification',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                });
            } else {
                // This is safe, because we are the first one. There is no password yet.
                // If a hacker tries this, he won't be able to sign in, because he needs to
                // verify the e-mail first (same as if the user didn't exist)
                // If we didn't set the password, we would allow a different kind of attack:
                // a hacker could send an e-mail to the user (try to register again, seindgin a new email which would trigger a different password change), right after the user registered (without verifying yet), when he had set a different password
                // user clicks on second e-mail -> this sets the hackers password instead
                user.verified = false;
                await user.changePassword(request.body.password);
                await PasswordToken.clearFor(user.id);
                await user.save();
            }
        }

        // Always return a token, so the response doesn't expose whether the account exists.
        // For an existing account the requester proved nothing, so the token must not be redeemable.
        const code = sendCode
            ? await EmailVerificationCode.createFor(user, user.email)
            : await EmailVerificationCode.createDecoy(user.organizationId, user.email);

        if (sendCode) {
            VerificationCodeService.send(code, user, organization, request.i18n).catch((error) => {
                void reportException({
                    error,
                    boundary: 'backend.auth.send_signup_verification',
                    logger,
                    body: 'Failed to send signup verification',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            });
        }

        return new Response(
            SignupResponse.create({
                token: code.token,
            }),
        );
    }
}
