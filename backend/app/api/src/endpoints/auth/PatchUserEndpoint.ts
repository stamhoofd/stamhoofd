import { logs } from '@opentelemetry/api';
import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { isPatch } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { EmailVerificationCode, Member, PasswordToken, Platform, User } from '@stamhoofd/models';
import type { UserWithMembers } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { LoginMethod, NewUser, UserPermissions } from '@stamhoofd/structures';

import { AuthenticatedStructures } from '../../helpers/AuthenticatedStructures.js';
import { Context } from '../../helpers/Context.js';
import { MemberUserSyncer } from '../../helpers/MemberUserSyncer.js';
import { ProfilePictureService } from '../../services/ProfilePictureService.js';
import { SessionService } from '../../services/SessionService.js';
import { VerificationCodeService } from '../../services/VerificationCodeService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = { id: string };
type Query = undefined;
type Body = AutoEncoderPatchType<NewUser>;
type ResponseBody = UserWithMembers;

export class PatchUserEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = NewUser.patchType() as Decoder<AutoEncoderPatchType<NewUser>>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/user/@id', { id: String });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope();
        const { user, token } = await Context.authenticate({ allowWithoutAccount: true });

        // Login-method changes require recent authentication; ordinary profile edits do not.
        // A password can only be set for the authenticated user, even with a fresh session.
        if (
            request.body.password ||
            request.body.hasPassword === false ||
            request.body.meta?.loginProviderIds
        ) {
            if (request.body.password && request.body.id !== user.id) {
                throw Context.auth.error();
            }
            await Context.authenticateFresh({ allowWithoutAccount: true });
        }

        if (request.body.id !== request.params.id) {
            throw new SimpleError({
                code: 'invalid_request',
                message: 'Invalid request: id mismatch',
                statusCode: 400,
            });
        }

        const editUser = request.body.id === user.id ? user : await User.getByID(request.body.id);

        if (
            !editUser ||
            !(await Context.auth.canAccessUser(editUser, PermissionLevel.Write)) ||
            editUser.isApiUser
        ) {
            throw Context.auth.notFoundOrNoAccess($t('%DE'));
        }

        const newEmail =
            request.body.email &&
            request.body.email !== editUser.email &&
            (await Context.auth.canEditUserEmail(editUser))
                ? request.body.email
                : null;

        // The email address is a credential of its own: whoever controls it can reset the
        // password. Replacing it needs recent authentication, like the other login methods.
        // Checked before anything is written, so a stale session changes nothing at all.
        if (newEmail) {
            await Context.authenticateFresh({ allowWithoutAccount: true });
        }

        if (request.body.profilePicture !== undefined) {
            // The picture of an account is personal: administrators change the picture of the member instead
            Context.assertNotImpersonating();
            if (editUser.id !== user.id) {
                throw Context.auth.error();
            }

            await ProfilePictureService.setForUser(editUser, request.body.profilePicture);
        }

        if (await Context.auth.canEditUserName(editUser)) {
            if (editUser.memberId) {
                const member = await Member.getByID(editUser.memberId);
                if (member) {
                    member.details.firstName = request.body.firstName ?? member.details.firstName;
                    member.details.lastName = request.body.lastName ?? member.details.lastName;

                    editUser.firstName = member.details.firstName;
                    editUser.lastName = member.details.lastName;
                    await member.save();

                    // Also propage the name change to other users of the same member if needed
                    await MemberUserSyncer.onChangeMember(member);
                }
            } else {
                editUser.firstName = request.body.firstName ?? editUser.firstName;
                editUser.lastName = request.body.lastName ?? editUser.lastName;
            }
        }

        if (!Context.isImpersonating) {
            if (
                request.body.language !== undefined &&
                request.body.language !== editUser.language
            ) {
                editUser.language = request.body.language;

                if (editUser.language !== null) {
                    for (const member of await Member.getMembersForUser(editUser)) {
                        member.details.language = editUser.language;
                        await member.save();
                    }
                }
            }
        }

        if (request.body.permissions !== undefined) {
            Context.assertNotImpersonating();

            if (!(await Context.auth.canAccessUser(editUser, PermissionLevel.Full))) {
                throw new SimpleError({
                    code: 'permission_denied',
                    message: $t('%DF'),
                });
            }

            if (request.body.permissions) {
                const platform = await Platform.getSharedStruct();

                if (organization) {
                    if (!(await Context.auth.hasFullAccess(organization.id))) {
                        // Cannot grant permissions for this organization
                        throw Context.auth.error();
                    }

                    editUser.permissions = UserPermissions.limitedPatch(
                        editUser.permissions,
                        request.body.permissions,
                        organization.id,
                    );

                    if (
                        editUser.id === user.id &&
                        (!editUser.permissions ||
                            !editUser.permissions
                                .forOrganization(organization, platform, editUser.email, {
                                    inheritFromPlatform: false,
                                })
                                ?.hasFullAccess()) &&
                        STAMHOOFD.environment !== 'development'
                    ) {
                        throw new SimpleError({
                            code: 'permission_denied',
                            message: $t('%DG'),
                        });
                    }
                } else {
                    if (!Context.auth.hasPlatformFullAccess()) {
                        // Cannot grant permissions for global permissions or any organization below
                        throw Context.auth.error();
                    }

                    if (editUser.permissions) {
                        editUser.permissions.patchOrPut(request.body.permissions);
                    } else {
                        editUser.permissions = request.body.permissions.isPut()
                            ? request.body.permissions
                            : null;
                    }

                    if (editUser.permissions && editUser.permissions.isEmpty) {
                        editUser.permissions = null;
                    }

                    if (
                        editUser.id === user.id &&
                        !editUser.permissions
                            ?.forPlatform(platform, editUser.email)
                            ?.hasFullAccess() &&
                        STAMHOOFD.environment !== 'development'
                    ) {
                        throw new SimpleError({
                            code: 'permission_denied',
                            message: $t('%DG'),
                        });
                    }
                }
            }
        }

        if (request.body.meta) {
            if (request.body.meta.loginProviderIds && isPatch(request.body.meta.loginProviderIds)) {
                // Delete deleted login providers
                for (const [key, value] of request.body.meta.loginProviderIds) {
                    if (value !== null) {
                        // Not allowed
                        throw Context.auth.error(
                            'You are not allowed to change the login provider ids',
                        );
                    }
                    Context.assertNotImpersonating();

                    if (editUser.meta?.loginProviderIds.has(key)) {
                        // Check has remaining method
                        if (
                            editUser.meta.loginProviderIds.size <= 1 &&
                            !editUser.hasPasswordBasedAccount()
                        ) {
                            throw new SimpleError({
                                code: 'invalid_request',
                                message: 'You cannot remove the last login provider',
                                human: $t('%DH'),
                                statusCode: 400,
                            });
                        }
                        editUser.meta.loginProviderIds.delete(key);
                    }
                }
            }
        }

        if (request.body.password) {
            if (editUser.id !== user.id) {
                throw Context.auth.error();
            }
            Context.assertNotImpersonating(); // normally not triggers because user and editUser won't be the same, but to be sure...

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

                if (!config.isEnabledForEmail(editUser.email)) {
                    throw new SimpleError({
                        code: 'not_supported',
                        message: 'Login method not supported',
                        human: $t('%DD'),
                        statusCode: 400,
                    });
                }
            }

            // password changes
            await editUser.changePassword(request.body.password);
            await PasswordToken.clearFor(editUser.id);
            await SessionService.clearFor({
                userId: editUser.id,
                keepAccessToken: token.accessToken,
            });
        }

        if (request.body.hasPassword === false) {
            if (editUser.hasPasswordBasedAccount()) {
                Context.assertNotImpersonating();

                // Check other login methods available
                if (!editUser.meta?.loginProviderIds?.size) {
                    throw new SimpleError({
                        code: 'invalid_request',
                        message: 'You cannot remove the last login provider',
                        human: $t('%DI'),
                        statusCode: 400,
                    });
                }
                editUser.password = null;
                await PasswordToken.clearFor(editUser.id);
                await SessionService.clearFor({
                    userId: editUser.id,
                    keepAccessToken: token.accessToken,
                });
            }
        }

        await editUser.save();

        if (newEmail) {
            // Don't return the token: the change can only be confirmed with the link in the email.
            // Otherwise the requester could guess the code, and confirming merges the account
            // that already uses this address.
            const code = await EmailVerificationCode.createFor(editUser, newEmail);
            VerificationCodeService.send(code, editUser, organization, request.i18n, false).catch(
                (error) => {
                    void reportException({
                        error,
                        boundary: 'backend.auth.send_address_change_verification',
                        logger,
                        body: 'Failed to send address change verification',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                },
            );

            throw new SimpleError({
                code: 'verify_email_link',
                message: 'Your email address needs verification via the link in the email',
                human: $t('%DJ'),
                statusCode: 403,
            });
        }

        return new Response(await AuthenticatedStructures.userWithMembers(editUser));
    }
}
