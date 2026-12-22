import { logs } from '@opentelemetry/api';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import {
    EmailVerificationCode,
    MFATOTP,
    MFAToken,
    PasswordToken,
    Platform,
    RateLimiter,
    Token,
    User,
    WebauthnCredential,
} from '@stamhoofd/models';
import type {
    ChallengeGrantStruct,
    MFAGrantStruct,
    PasswordGrantStruct,
    PasswordTokenGrantStruct,
    RefreshTokenGrantStruct,
    RequestChallengeGrantStruct,
} from '@stamhoofd/structures';
import {
    CreateTokenStruct,
    LoginMethod,
    MFAMethodType,
    SessionLoginMethod,
    SignupResponse,
    Token as TokenStruct,
} from '@stamhoofd/structures';

import { Context } from '../../helpers/Context.js';
import { RecoveryCodeHelper } from '../../helpers/RecoveryCodeHelper.js';
import { TOTPHelper } from '../../helpers/TOTPHelper.js';
import { mfaVerificationRateLimiter, TwoFactorHelper } from '../../helpers/TwoFactorHelper.js';
import { WebauthnHelper } from '../../helpers/WebauthnHelper.js';
import { SessionService } from '../../services/SessionService.js';
import { VerificationCodeService } from '../../services/VerificationCodeService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body =
    | RequestChallengeGrantStruct
    | ChallengeGrantStruct
    | RefreshTokenGrantStruct
    | PasswordTokenGrantStruct
    | PasswordGrantStruct
    | MFAGrantStruct;
type ResponseBody = TokenStruct;

/**
 * Counts every attempt, also a successful one: this is what bounds the password hashing
 * work an anonymous caller can trigger. Loose, because a club shares one address.
 */
export const passwordLoginIPLimiter = new RateLimiter({
    limits: [
        {
            limit: 60,
            duration: 60 * 1000,
        },
        {
            limit: 300,
            duration: 15 * 60 * 1000,
        },
    ],
});

/**
 * A botnet has a fresh IP budget per address, so cap guesses per account too. Only failed
 * attempts count, but once the limit is reached a correct password is refused as well:
 * letting it through would give no protection against guessing.
 *
 * Keyed on the lowercased username, never on the account or the organization: a limit that
 * only hits existing accounts would tell an attacker which addresses have one, and a budget per
 * organization would multiply the guesses against an account that can sign in on every
 * organization. See {@link PASSWORD_LOGIN_USERNAME_PATTERN} for why lowercasing is enough.
 */
export const passwordLoginUsernameLimiter = new RateLimiter({
    limits: [
        {
            limit: 10,
            duration: 5 * 60 * 1000,
        },
        {
            limit: 30,
            duration: 60 * 60 * 1000,
        },
        {
            limit: 40,
            duration: 12 * 60 * 60 * 1000,
        },
    ],
});

/**
 * Printable ASCII without spaces, the only usernames password login accepts. At most 255
 * characters, the size of users.email, because the username is kept as a key in memory.
 *
 * users.email is compared case and accent insensitively, so MySQL finds the same account for
 * many spellings (accents, ignored characters, trailing spaces), and each spelling would get its
 * own budget in {@link passwordLoginUsernameLimiter}. Within these characters MySQL only treats
 * upper and lower case as equal, so the lowercased username is a safe key. Do not widen this
 * without the test that checks it against MySQL.
 */
export const PASSWORD_LOGIN_USERNAME_PATTERN = /^[\x21-\x7E]{1,255}$/;

/**
 * The amount of password checks that are running per account key.
 */
const pendingPasswordLogins = new Map<string, number>();

export class CreateTokenEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected bodyDecoder = CreateTokenStruct;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/oauth/token', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        // TODO: add some extra brute force measurements here
        // - add random delay here, increased by the amount of failed attempts (used to slow down). Also on a successfull comparison!
        // - add required CAPTCHA after x failed attempts for a given username (no matter if the username exists or not)
        // - if, even after the CAPTCHAs, the account reaches a given count of failed attempts, the account should be locked out for an hour or even a day (only login endpoint)
        // - Detect attacks on random accounts (using email list + most used passwords) and temorary require CAPTCHA on all accounts
        const organization = await Context.setOptionalOrganizationScope({
            willAuthenticate: false,
        });

        switch (request.body.grantType) {
            case 'refresh_token': {
                const oldToken = await SessionService.getByRefreshToken(request.body.refreshToken);
                if (!oldToken) {
                    throw new SimpleError({
                        code: 'invalid_refresh_token',
                        message: 'Invalid refresh token',
                        statusCode: 400,
                    });
                }

                if (
                    oldToken.user.organizationId !== null &&
                    oldToken.user.organizationId !== (organization?.id ?? null)
                ) {
                    // Invalid scope
                    throw new SimpleError({
                        code: 'invalid_refresh_token',
                        message: 'Invalid refresh token',
                        statusCode: 400,
                    });
                }

                const token = await SessionService.rotateSession(oldToken);

                if (!token) {
                    throw new SimpleError({
                        code: 'error',
                        message: 'Could not generate token',
                        human: $t('%D6'),
                        statusCode: 500,
                    });
                }

                await oldToken.user.markActive();

                const st = new TokenStruct(token);
                return new Response(st);
            }

            case 'password': {
                passwordLoginIPLimiter.track(request.request.getIP());

                const errBody = {
                    code: 'invalid_username_or_password',
                    message: 'Invalid username or password',
                    human: $t('%D9'),
                    statusCode: 400,
                };

                if (
                    !PASSWORD_LOGIN_USERNAME_PATTERN.test(request.body.username) ||
                    !request.body.username.includes('@')
                ) {
                    // Same answer as a wrong password, whether or not MySQL would have found
                    // an account for this spelling
                    throw new SimpleError(errBody);
                }

                if (STAMHOOFD.userMode === 'platform') {
                    const platform = await Platform.getSharedPrivateStruct();
                    const config = platform.config.loginMethods.get(LoginMethod.Password);
                    if (!config) {
                        throw new SimpleError({
                            code: 'not_supported',
                            message: 'This platform does not support password login',
                            human: $t('%D7'),
                            statusCode: 400,
                        });
                    }

                    if (!config.isEnabledForEmail(request.body.username)) {
                        throw new SimpleError({
                            code: 'not_supported',
                            message: 'Login method not supported',
                            human: $t('%D8'),
                            statusCode: 400,
                        });
                    }
                }

                const accountKey = request.body.username.toLowerCase();

                // Attempts that are still verifying a password count towards the limit too,
                // otherwise parallel guesses all pass the check before the first failure is
                // counted
                const pending = pendingPasswordLogins.get(accountKey) ?? 0;
                passwordLoginUsernameLimiter.check(accountKey, pending + 1);
                pendingPasswordLogins.set(accountKey, pending + 1);

                let user: User | undefined;
                try {
                    user = await User.login(
                        organization?.id ?? null,
                        request.body.username,
                        request.body.password,
                    );
                } finally {
                    const remaining = (pendingPasswordLogins.get(accountKey) ?? 1) - 1;
                    if (remaining > 0) {
                        pendingPasswordLogins.set(accountKey, remaining);
                    } else {
                        pendingPasswordLogins.delete(accountKey);
                    }
                }

                if (!user) {
                    passwordLoginUsernameLimiter.track(accountKey);
                    throw new SimpleError(errBody);
                }

                // Yay! Valid password
                // Now check if e-mail is already validated
                // if not: throw a validation error (e-mail validation is required)
                if (!user.verified) {
                    const code = await EmailVerificationCode.createFor(user, user.email);
                    VerificationCodeService.send(code, user, organization, request.i18n).catch(
                        (error) => {
                            void reportException({
                                error,
                                boundary: 'backend.auth.send_login_verification',
                                logger,
                                body: 'Failed to send login verification',
                                attributes: { errorType: errorDiagnostics(error).errorType },
                            });
                        },
                    );

                    throw new SimpleError({
                        code: 'verify_email',
                        message: 'Your email address needs verification',
                        human: $t('%DA'),
                        meta: SignupResponse.create({
                            token: code.token,
                        }).encode({ version: request.request.getVersion() }),
                        statusCode: 403,
                    });
                }

                // Second factor / forced enrollment: block the session until the user
                // completes (or first sets up) a second factor. Shared with every other
                // grant that mints a session from a single primary credential.
                await TwoFactorHelper.assertSecondFactorOrThrow(
                    user,
                    organization,
                    request.request.getVersion(),
                    { loginMethod: SessionLoginMethod.Password, i18n: request.i18n },
                );

                const token = await SessionService.createSession(user, {
                    loginMethod: SessionLoginMethod.Password,
                    authenticatedAt: new Date(),
                });

                if (!token) {
                    throw new SimpleError({
                        code: 'error',
                        message: 'Could not generate token',
                        human: $t('%D6'),
                        statusCode: 500,
                    });
                }

                await user.markActive();

                const st = new TokenStruct(token);
                return new Response(st);
            }

            case 'mfa': {
                const mfaToken = await MFAToken.getValid(request.body.mfaToken, 'login');
                if (!mfaToken) {
                    throw new SimpleError({
                        code: 'invalid_mfa_token',
                        message: 'The MFA session is invalid or expired',
                        human: $t('%ZhJ'),
                        statusCode: 400,
                    });
                }

                const user = await User.getByID(mfaToken.userId);
                if (!user) {
                    await mfaToken.consume();
                    throw new SimpleError({
                        code: 'invalid_mfa_token',
                        message: 'The MFA session is invalid or expired',
                        human: $t('%ZhJ'),
                        statusCode: 400,
                    });
                }

                // Scope check (same rules as refresh/password_token)
                if (
                    (organization &&
                        user.organizationId &&
                        user.organizationId !== organization.id) ||
                    (!organization && user.organizationId)
                ) {
                    throw new SimpleError({
                        code: 'invalid_mfa_token',
                        message: 'The MFA session is invalid or expired',
                        human: $t('%ZhJ'),
                        statusCode: 400,
                    });
                }

                // Aggregate brute-force protection across ALL of this user's MFA tokens
                // (the per-token counter alone can be bypassed by minting new tokens).
                // This MUST run before verification so that, once the limit is hit, even a
                // correct code is rejected — otherwise a lucky/leaked code would still let
                // an attacker through after unlimited guesses.
                mfaVerificationRateLimiter.track(user.id);

                let verified = false;
                if (request.body.method === MFAMethodType.TOTP) {
                    const code = request.body.code ?? '';
                    for (const totp of await MFATOTP.getConfirmedForUser(user.id)) {
                        const counter = TOTPHelper.verify(code, totp.secret);
                        if (counter === null) {
                            continue;
                        }
                        // Claiming the step counter both rejects a still-valid code that was
                        // accepted before (replay) and settles two requests that submit the
                        // same code at the same time: only one of them gets the claim.
                        if (await totp.claimCounter(counter)) {
                            verified = true;
                            break;
                        }
                    }
                } else if (request.body.method === MFAMethodType.RecoveryCode) {
                    verified = await RecoveryCodeHelper.consume(user.id, request.body.code ?? '');
                } else if (request.body.method === MFAMethodType.Passkey) {
                    const assertion = request.body.assertion;
                    const credentialId = assertion?.id;
                    if (mfaToken.webauthnChallenge && assertion && credentialId) {
                        const credential = await WebauthnCredential.getByCredentialId(credentialId);
                        if (credential && credential.userId === user.id) {
                            const newCounter = await WebauthnHelper.verifyAuthentication(
                                assertion,
                                mfaToken.webauthnChallenge,
                                credential,
                            );
                            if (newCounter !== null) {
                                credential.counter = newCounter;
                                credential.lastUsedAt = new Date();
                                await credential.save();
                                verified = true;
                            }
                        }
                    }
                }

                if (!verified) {
                    const locked = await mfaToken.registerFailedAttempt();
                    throw new SimpleError({
                        code: locked ? 'too_many_attempts' : 'invalid_mfa_code',
                        message: locked ? 'Too many attempts' : 'Invalid code',
                        human: locked ? $t('%ZhT') : $t('%Zgp'),
                        statusCode: locked ? 429 : 400,
                        field: 'code',
                    });
                }

                if (!(await mfaToken.consume())) {
                    // Another request already completed this challenge.
                    throw new SimpleError({
                        code: 'invalid_mfa_token',
                        message: 'The MFA session is invalid or expired',
                        human: $t('%ZhJ'),
                        statusCode: 400,
                    });
                }

                const token = await SessionService.createSession(user, {
                    loginMethod: mfaToken.loginMethod,
                    authenticatedAt: new Date(),
                });
                await user.markActive();

                const st = new TokenStruct(token);
                return new Response(st);
            }

            case 'password_token': {
                const passwordToken = await PasswordToken.getToken(request.body.token);
                if (!passwordToken) {
                    throw new SimpleError({
                        code: 'invalid_token',
                        message: 'Invalid token',
                        human: $t('%DB'),
                        statusCode: 400,
                    });
                }

                // Check scope
                if (
                    organization &&
                    passwordToken.user.organizationId &&
                    passwordToken.user.organizationId !== organization.id
                ) {
                    // user of a different organization
                    throw new SimpleError({
                        code: 'invalid_token',
                        message: 'Invalid token',
                        human: $t('%DB'),
                        statusCode: 400,
                    });
                }

                if (!organization && passwordToken.user.organizationId) {
                    // User is scoped to a single organization, while the request is not
                    throw new SimpleError({
                        code: 'invalid_token',
                        message: 'Invalid token',
                        human: $t('%DB'),
                        statusCode: 400,
                    });
                }

                // A valid password-reset/magic-link token is a single primary credential:
                // enforce the same second-factor gate as the password grant, otherwise
                // anyone with a reset link (i.e. email access) could bypass the user's 2FA
                // and even wipe their factors with the resulting fresh session.
                //
                // Forced enrollment (the user has no factor yet) additionally returns a
                // temporary session token: this flow is also used to choose a first
                // password (invites), which the client can only do with a session.
                //
                // The link was emailed to the account, so this is also how a long-inactive
                // admin confirms their email address and gets to enroll after all.
                await TwoFactorHelper.assertSecondFactorOrThrow(
                    passwordToken.user,
                    organization,
                    request.request.getVersion(),
                    {
                        loginMethod: SessionLoginMethod.Email,
                        i18n: request.i18n,
                        allowTemporarySession: true,
                    },
                );

                // Important to create a new token before adjusting the old token
                const token = await SessionService.createSession(passwordToken.user, {
                    loginMethod: SessionLoginMethod.Email,
                    authenticatedAt: new Date(),
                });

                // TODO: make token short lived until renewal

                if (!token) {
                    throw new SimpleError({
                        code: 'error',
                        message: 'Could not generate token',
                        human: $t('%DC'),
                        statusCode: 500,
                    });
                }

                // For now we keep the password token because the user might want to reload the page or load it on a different device/browser
                // await passwordToken.delete();

                // Verify this email address, since the user can't change its email address without being verified
                if (!token.user.verified) {
                    token.user.verified = true;
                    await token.user.save();
                }

                await token.user.markActive();

                const st = new TokenStruct(token);
                return new Response(st);
            }

            default: {
                // t should always be 'never' so we get no compiler error when this compiles
                // if you get a compiler error here, you missed a possible value for grantType
                throw new Error('Grant type ' + request.body.grantType + ' not supported');
            }
        }
    }
}
