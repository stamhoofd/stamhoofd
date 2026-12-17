import { logs } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import {
    CachedBalance,
    Member,
    MemberUser,
    MFARecoveryCode,
    MFATOTP,
    MFAToken,
    Organization,
    Platform,
    User,
    WebauthnChallenge,
    WebauthnCredential,
} from '@stamhoofd/models';
import {
    EmailTemplateType,
    ReceivableBalanceType,
    Replacement,
    User as UserStruct,
} from '@stamhoofd/structures';
import { UserAccount, UserAccountMember } from '@stamhoofd/structures/users/UserAccount.js';
import { Formatter } from '@stamhoofd/utility';

import { sendEmailTemplate } from '../helpers/EmailBuilder.js';
import { TwoFactorHelper } from '../helpers/TwoFactorHelper.js';
import { SessionService } from './SessionService.js';
import { TwoFactorAuditLogService } from './TwoFactorAuditLogService.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * The accounts overview of the administration portal: what a full platform administrator sees
 * of an account, and the actions they can take on it.
 */
export class UserAccountService {
    /**
     * What an administrator of an organization sees of the accounts in its data retention plan: no permissions, members,
     * login methods or balances, which can be about other organizations.
     */
    static getLimitedStructures(users: User[]): UserAccount[] {
        return users.map((user) =>
            UserAccount.create({
                user: UserStruct.create({
                    id: user.id,
                    firstName: user.firstName,
                    lastName: user.lastName,
                    email: user.email,
                    organizationId: user.organizationId,
                    lastActiveAt: user.lastActiveAt,
                }),
                createdAt: user.createdAt,
            }),
        );
    }

    static async getStructures(users: User[]): Promise<UserAccount[]> {
        if (users.length === 0) {
            return [];
        }

        const userIds = users.map((u) => u.id);

        const organizationIds = Formatter.uniqueArray(
            users.flatMap((u) => [
                ...(u.organizationId ? [u.organizationId] : []),
                ...(u.permissions?.organizationPermissions.keys() ?? []),
            ]),
        );

        const organizations: Organization[] =
            organizationIds.length > 0 ? await Organization.getByIDs(...organizationIds) : [];
        const memberUsers = await MemberUser.select().where('usersId', userIds).fetch();
        const balances = await CachedBalance.getForObjects(
            userIds,
            null,
            ReceivableBalanceType.user,
        );

        const memberIds = Formatter.uniqueArray(memberUsers.map((m) => m.membersId));
        const members = memberIds.length > 0 ? await Member.getByIDs(...memberIds) : [];

        const structures = users.map((user) => {
            const permissionOrganizationIds = [
                ...(user.permissions?.organizationPermissions.keys() ?? []),
            ];
            const organization = organizations.find((o) => o.id === user.organizationId);

            return UserAccount.create({
                user: user.getStructure(),
                organization: organization?.getBaseStructure() ?? null,
                createdAt: user.createdAt,
                loginProviders: [...(user.meta?.loginProviderIds.keys() ?? [])],
                members: memberUsers
                    .filter((m) => m.usersId === user.id)
                    .flatMap((m) => {
                        const member = members.find((member) => member.id === m.membersId);
                        if (!member) {
                            return [];
                        }
                        return [
                            UserAccountMember.create({
                                id: member.id,
                                firstName: member.details.firstName,
                                name: member.details.name,
                                birthDay: member.details.birthDay,
                            }),
                        ];
                    }),
                permissionOrganizations: organizations
                    .filter((o) => permissionOrganizationIds.includes(o.id))
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((o) => o.getBaseStructure()),
                outstandingBalance: balances
                    .filter((b) => b.objectId === user.id)
                    .reduce((total, b) => total + b.amountOpen, 0),
            });
        });

        await TwoFactorHelper.fillTwoFactorStatus(structures.map((s) => s.user));

        return structures;
    }

    /**
     * Remove every two-factor method of a user, recovery codes included, on behalf of an
     * administrator. For a user who lost access to all their methods.
     *
     * The administrator has to check the identity of whoever asked for this, which we cannot
     * verify here. So the user and all the other full platform administrators are told about
     * it, and it is audit-logged.
     */
    static async resetTwoFactor(user: User, admin: User) {
        const hadFactors = await TwoFactorHelper.userHasFactors(user.id);
        const recoveryCodes = await MFARecoveryCode.getUnusedForUser(user.id);

        if (!hadFactors && recoveryCodes.length === 0) {
            throw new SimpleError({
                code: 'no_two_factor',
                message: 'This user has no two-factor methods',
                human: $t('%a9w'),
            });
        }

        await MFATOTP.deleteForUser(user.id);
        await WebauthnCredential.deleteForUser(user.id);
        await WebauthnChallenge.deleteForUser(user.id);
        await MFARecoveryCode.deleteForUser(user.id);
        await MFAToken.clearFor(user.id);

        // Logged as soon as the factors are gone, so a failure further on cannot hide the reset
        await TwoFactorAuditLogService.logResetByAdministrator(user, admin);

        // Whoever still holds a session of this account is signed out, like for every other
        // change to the credentials of an account
        await SessionService.deleteAllFor({ userId: user.id });

        // Sent separately: the other administrators have to hear about it, also when the email
        // to the user fails
        this.sendTwoFactorResetEmailToUser(user).catch((e) => {
            void reportException({
                error: e,
                boundary: 'backend.auth.notify_user_of_two_factor_reset',
                logger,
                body: 'Failed to notify user of their two-factor reset',
            });
        });
        this.sendTwoFactorResetEmailToAdministrators(user, admin).catch((e) => {
            void reportException({
                error: e,
                boundary: 'backend.auth.notify_admins_of_two_factor_reset',
                logger,
                body: 'Failed to notify the administrators of the two-factor reset of user',
            });
        });
    }

    /**
     * Delete an account and everything that only exists for the account itself (sessions,
     * two-factor methods, links with members...). Members, orders, payments and balance items
     * stay: the database cascades or clears their reference to the user.
     */
    static async delete(user: User) {
        await SessionService.deleteAllFor({ userId: user.id });
        await user.delete();
    }

    /**
     * The account an administrator wants to act on. The system user and API keys are not
     * accounts of a person, so they are never returned.
     */
    static async getByID(id: string): Promise<User> {
        const user = await User.getByID(id);
        if (!user || user.isSystemUser || user.isApiUser) {
            throw new SimpleError({
                code: 'not_found',
                message: 'User not found',
                human: $t('%aAD'),
                statusCode: 404,
            });
        }
        return user;
    }

    private static async sendTwoFactorResetEmailToUser(user: User) {
        await sendEmailTemplate(null, {
            recipients: [user.createRecipient()],
            template: {
                type: EmailTemplateType.TwoFactorResetNotification,
            },
            type: 'transactional',
        });
    }

    private static async sendTwoFactorResetEmailToAdministrators(user: User, admin: User) {
        const platform = await Platform.getSharedPrivateStruct();
        const otherFullAdmins = (await User.getPlatformAdmins({ verified: true })).filter(
            (a) =>
                a.id !== admin.id &&
                a.id !== user.id &&
                a.permissions?.forPlatform(platform, a.email)?.hasFullAccess(),
        );

        if (otherFullAdmins.length === 0) {
            return;
        }

        await sendEmailTemplate(null, {
            recipients: otherFullAdmins.map((a) =>
                a.createRecipient(
                    Replacement.create({
                        token: 'adminName',
                        value: admin.name ?? admin.email,
                    }),
                    Replacement.create({
                        token: 'accountEmail',
                        value: user.email,
                    }),
                ),
            ),
            template: {
                type: EmailTemplateType.TwoFactorResetAdminNotification,
            },
            type: 'transactional',
        });
    }
}
