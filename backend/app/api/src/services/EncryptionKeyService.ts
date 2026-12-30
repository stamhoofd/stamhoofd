import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization } from '@stamhoofd/models';
import { AuditLog, EncryptedData, EncryptionKey, User } from '@stamhoofd/models';
import {
    AuditLogReplacement,
    AuditLogSource,
    AuditLogType,
    EncryptionKey as EncryptionKeyStruct,
    EncryptionKeyType,
    EncryptionKeyUnlockData,
    EncryptionKeyUser,
} from '@stamhoofd/structures';

import { Context } from '../helpers/Context.js';

/**
 * Security keys exist on two levels: an organization, or the platform. The level of a
 * request follows from its scope, like everywhere else: the host of an organization is
 * that organization, a request without organization is the platform.
 */
export class EncryptionKeyService {
    /**
     * Authenticate a full administrator of the level of the request.
     *
     * Changing the keys of a level (`sensitive`) also requires a recent authentication, which
     * includes the second factor of an account that has one.
     *
     * @returns the organization of the level, or null for the platform
     */
    static async authenticate(options: {
        sensitive: boolean;
    }): Promise<{ user: User; organization: Organization | null }> {
        const organization = await Context.setOptionalOrganizationScope();
        const { user } = options.sensitive
            ? await Context.authenticateFresh()
            : await Context.authenticate();

        if (organization) {
            if (!(await Context.auth.hasFullAccess(organization.id))) {
                throw Context.auth.error();
            }
        } else if (!Context.auth.hasPlatformFullAccess()) {
            throw Context.auth.error();
        }

        return { user, organization };
    }

    /**
     * An organization adds keys only after the platform, because every item of an organization
     * is also encrypted for the keys of the platform, and only the platform can open data of
     * an organization that lost all its keys.
     *
     * The platform itself has nobody above it: once there is data and none of its keys is
     * active, no key could approve a new one.
     */
    static async assertCanAddKey(organizationId: string | null): Promise<void> {
        if (await EncryptionKey.hasActiveForLevel(null)) {
            return;
        }

        if (organizationId !== null) {
            throw new SimpleError({
                code: 'encryption_key_platform_key_required',
                message: 'The platform has no active security key yet',
                human: $t(
                    'Het platform heeft nog geen beveiligingssleutel. Je kan pas een beveiligingssleutel toevoegen nadat het platform er een heeft.',
                ),
                statusCode: 400,
            });
        }

        if (await this.hasDataForKeysOf(null)) {
            throw new SimpleError({
                code: 'encryption_key_existing_data',
                message: 'There is encrypted data that a new key of the platform cannot read',
                human: $t(
                    'Er is al versleutelde data die een nieuwe beveiligingssleutel van het platform niet kan openen.',
                ),
                statusCode: 400,
            });
        }
    }

    /**
     * Whether a new key of the level is pending until an active key approves it. Only the first
     * key of a level is active right away, and only when there is no data yet that has to be
     * made readable for it.
     */
    static async needsApproval(organizationId: string | null): Promise<boolean> {
        return (
            (await EncryptionKey.hasActiveForLevel(organizationId)) ||
            (await this.hasDataForKeysOf(organizationId))
        );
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

    static async logKeyAdded(key: EncryptionKey, user: User) {
        const log = this.createLog(AuditLogType.EncryptionKeyAdded, key, user);

        const type = AuditLogReplacement.enum('EncryptionKeyType', key.type);
        if (type) {
            log.replacements.set('type', type);
        }

        await log.save();
    }

    static async logKeyApproved(key: EncryptionKey, approver: EncryptionKey, user: User) {
        const log = this.createLog(AuditLogType.EncryptionKeyApproved, key, user);
        log.replacements.set('approver', AuditLogReplacement.string(approver.name));
        await log.save();
    }

    /**
     * The keys decide who can read encrypted data, and they are not an audit-logged model:
     * a change is logged explicitly, at the moment it is effective.
     */
    private static createLog(type: AuditLogType, key: EncryptionKey, user: User) {
        const log = new AuditLog();
        log.type = type;
        log.source = AuditLogSource.User;
        log.userId = user.id;
        log.objectId = key.id;

        // A key of the platform stays private for the platform
        log.organizationId = key.organizationId;

        log.replacements = new Map([['k', AuditLogReplacement.string(key.name)]]);
        return log;
    }
}
