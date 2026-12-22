import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization, Token } from '@stamhoofd/models';
import { AuditLog, EncryptedData, EncryptionKey, User, UserSession } from '@stamhoofd/models';
import {
    AuditLogReplacement,
    AuditLogSource,
    AuditLogType,
    EncryptionKey as EncryptionKeyStruct,
    EncryptionKeyType,
    EncryptionKeyUnlockData,
    EncryptionKeyUser,
    SessionLoginMethod,
} from '@stamhoofd/structures';

import { Context } from '../helpers/Context.js';
import { TwoFactorHelper } from '../helpers/TwoFactorHelper.js';

/**
 * Security keys exist on two levels: an organization, or the platform. The level of a
 * request follows from its scope, like everywhere else: the host of an organization is
 * that organization, a request without organization is the platform.
 */
export class EncryptionKeyService {
    /**
     * Authenticate a full administrator of the level of the request.
     *
     * Changing the keys of a level (`sensitive`) also requires a recent authentication and
     * two-factor authentication, see hasTwoFactor.
     *
     * @returns the organization of the level, or null for the platform
     */
    static async authenticate(options: {
        sensitive: boolean;
    }): Promise<{ user: User; organization: Organization | null }> {
        const organization = await Context.setOptionalOrganizationScope();
        const { user, token } = options.sensitive
            ? await Context.authenticateFresh()
            : await Context.authenticate();

        if (organization) {
            if (!(await Context.auth.hasFullAccess(organization.id))) {
                throw Context.auth.error();
            }
        } else if (!Context.auth.hasPlatformFullAccess()) {
            throw Context.auth.error();
        }

        if (options.sensitive && !(await this.hasTwoFactor(user, token))) {
            throw new SimpleError({
                code: 'two_factor_required',
                message: 'Two-factor authentication is required to manage security keys',
                human: $t('%Zgz'),
                statusCode: 403,
            });
        }

        return { user, organization };
    }

    /**
     * Whether the account has a confirmed second factor of its own, or the session was
     * authenticated by an external identity provider, which is trusted to apply its own
     * second factor (like when logging in).
     *
     * For SSO this looks at the session and not at the account: an account that can log in
     * with SSO but used its password for this session still needs a factor of its own.
     *
     * This does not prove that the session passed that factor. Whoever knows the password of
     * an account without a factor can enroll one and log in with it again; no check on the
     * session stops that. Adding a key is therefore written to the audit log, and the
     * administrators will get a notification.
     */
    private static async hasTwoFactor(user: User, token: Token): Promise<boolean> {
        if (await TwoFactorHelper.userHasFactors(user.id)) {
            return true;
        }

        const session = await UserSession.getByID(token.sessionId);
        return (
            !!session &&
            session.userId === user.id &&
            session.loginMethod === SessionLoginMethod.SSO
        );
    }

    /**
     * Only the first key of a level can be added for now: it is active right away. A later
     * key has to be approved by an active key, which is not possible yet.
     *
     * A first key is only active right away when there is no data it has to read yet: an
     * active key would have to make that data readable for it, which is approving it. An
     * organization adds keys only after the platform, because every item of an organization
     * is also encrypted for the keys of the platform, and only the platform can open data
     * of an organization that lost all its keys.
     *
     * Once keys can be approved, the key is stored as pending instead.
     */
    static async assertCanAddKey(organizationId: string | null): Promise<void> {
        if (await EncryptionKey.hasActiveForLevel(organizationId)) {
            throw new SimpleError({
                code: 'encryption_key_approval_not_available',
                message:
                    'This level already has an active security key, and approving an additional key is not available yet',
                human: $t(
                    'Er is al een actieve beveiligingssleutel. Een extra beveiligingssleutel toevoegen is nog niet mogelijk.',
                ),
                statusCode: 400,
            });
        }

        if (organizationId !== null && !(await EncryptionKey.hasActiveForLevel(null))) {
            throw new SimpleError({
                code: 'encryption_key_platform_key_required',
                message: 'The platform has no active security key yet',
                human: $t(
                    'Het platform heeft nog geen beveiligingssleutel. Je kan pas een beveiligingssleutel toevoegen nadat het platform er een heeft.',
                ),
                statusCode: 400,
            });
        }

        if (!(await this.hasDataForKeysOf(organizationId))) {
            return;
        }
        if (organizationId === null) {
            throw new SimpleError({
                code: 'encryption_key_existing_data',
                message: 'There is encrypted data that a new key of the platform cannot read',
                human: $t(
                    'Er is al versleutelde data die een nieuwe beveiligingssleutel van het platform niet kan openen.',
                ),
                statusCode: 400,
            });
        }
        throw new SimpleError({
            code: 'encryption_key_approval_not_available',
            message:
                'This organization already has encrypted data, and approving a key is not available yet',
            human: $t(
                'Er is al versleutelde data. Een nieuwe beveiligingssleutel moet goedgekeurd worden, en dat is nog niet mogelijk.',
            ),
            statusCode: 400,
        });
    }

    /**
     * Whether there is data a key of this level has to read: the data of the organization,
     * or for the platform all data.
     */
    private static async hasDataForKeysOf(organizationId: string | null): Promise<boolean> {
        const count =
            organizationId === null
                ? await EncryptedData.select().count()
                : await EncryptedData.select().where('organizationId', organizationId).count();
        return count > 0;
    }

    /**
     * A synced passkey (backup eligible) or the authenticator that is built into a device
     * is a passkey. Anything else is bound to a separate device: a hardware key.
     *
     * The backup eligibility is signed by the authenticator. The transports and the
     * attachment are only reported by the browser, which is fine: the type only decides
     * which icon is shown.
     */
    static getType(registration: {
        backupEligible: boolean;
        transports: string[];
        authenticatorAttachment: string | null;
    }): EncryptionKeyType {
        if (
            registration.backupEligible ||
            registration.authenticatorAttachment === 'platform' ||
            registration.transports.includes('internal')
        ) {
            return EncryptionKeyType.Passkey;
        }
        return EncryptionKeyType.HardwareKey;
    }

    /**
     * The levels whose keys the authenticated user may unlock in the scope of the request:
     * the organization of the scope for any administrator of it, and the platform for any
     * administrator of the platform. Empty for somebody who is no administrator.
     *
     * Decides both which keys `GET /encryption-keys/unlock-data` returns and which wraps a
     * feature returns with an encrypted item, so a user never receives wraps of a key they
     * cannot unlock: an administrator of an organization never gets the wraps of the keys
     * of the platform.
     */
    static async getUnlockableLevels(): Promise<(string | null)[]> {
        const organization = Context.organization ?? null;
        const levels: (string | null)[] = [];

        if (organization && (await Context.auth.hasSomeAccess(organization.id))) {
            levels.push(organization.id);
        }
        if (Context.auth.hasSomePlatformAccess()) {
            levels.push(null);
        }
        return levels;
    }

    /**
     * The active keys of the given levels, in the order of the levels.
     */
    static async getActiveKeys(levels: (string | null)[]): Promise<EncryptionKey[]> {
        const keys: EncryptionKey[] = [];
        for (const level of levels) {
            keys.push(...(await EncryptionKey.getForLevel(level)).filter((k) => k.isActive));
        }
        return keys;
    }

    static getUnlockData(keys: EncryptionKey[]): EncryptionKeyUnlockData[] {
        return keys.map((key) =>
            EncryptionKeyUnlockData.create({
                id: key.id,
                organizationId: key.organizationId,
                name: key.name,
                type: key.type,
                algorithm: key.algorithm,
                publicKey: key.publicKey,
                encryptedPrivateKey: key.encryptedPrivateKey,
                prfSalt: key.prfSalt,
                credentialId: key.credentialId,
                transports: key.transports,
                rpId: key.rpId,
            }),
        );
    }

    static async getStructures(keys: EncryptionKey[]): Promise<EncryptionKeyStruct[]> {
        const userIds = [...new Set(keys.flatMap((k) => k.createdByUserId ?? []))];
        const users = userIds.length > 0 ? await User.getByIDs(...userIds) : [];

        return keys.map((key) => {
            const user = users.find((u) => u.id === key.createdByUserId);
            return EncryptionKeyStruct.create({
                id: key.id,
                organizationId: key.organizationId,
                name: key.name,
                type: key.type,
                algorithm: key.algorithm,
                publicKey: key.publicKey,
                createdBy: user
                    ? EncryptionKeyUser.create({
                          id: user.id,
                          name: user.name ?? '',
                          email: user.email,
                      })
                    : null,
                createdAt: key.createdAt,
                approvedAt: key.approvedAt,
                approvedByKeyId: key.approvedByKeyId,
            });
        });
    }

    /**
     * The keys decide who can read encrypted data, and they are not an audit-logged model:
     * a change is logged explicitly, at the moment it is effective.
     */
    static async logKeyAdded(key: EncryptionKey, user: User) {
        const log = new AuditLog();
        log.type = AuditLogType.EncryptionKeyAdded;
        log.source = AuditLogSource.User;
        log.userId = user.id;
        log.objectId = key.id;

        // A key of the platform stays private for the platform
        log.organizationId = key.organizationId;

        log.replacements = new Map([['k', AuditLogReplacement.string(key.name)]]);

        const type = AuditLogReplacement.enum('EncryptionKeyType', key.type);
        if (type) {
            log.replacements.set('type', type);
        }

        await log.save();
    }
}
