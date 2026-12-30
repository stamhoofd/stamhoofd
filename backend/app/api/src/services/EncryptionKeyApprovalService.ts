import { SimpleError } from '@stamhoofd/common-errors';
import { EncryptionError, validateWrappedKey } from '@stamhoofd/encryption';
import type { User } from '@stamhoofd/models';
import {
    EncryptedData,
    EncryptedDataKey,
    EncryptionKey,
    WebauthnChallenge,
    WebauthnChallengePurpose,
} from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { SQL } from '@stamhoofd/node-sql';
import type { ApproveEncryptionKeyRequest } from '@stamhoofd/structures';
import { EncryptionKeyWrap } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

import { WebauthnHelper } from '../helpers/WebauthnHelper.js';
import { EncryptionKeyService } from './EncryptionKeyService.js';

const INSERT_BATCH_SIZE = 500;

/**
 * Makes a pending security key active: an active key opens the wraps of all data the pending key
 * has to read, wraps them for the pending key in the browser, and the server stores them together
 * with the approval. The server never sees a key it can open data with.
 *
 * A key approves a pending key of its own level. A key of the platform can also approve a key of an
 * organization, which is how an organization that lost its keys gets access again.
 */
export class EncryptionKeyApprovalService {
    /**
     * The wraps of the approving key for all data the pending key has to read.
     */
    static async getWraps(options: {
        organizationId: string | null;
        approvedByKeyId: string;
        pendingKeyId: string;
    }): Promise<EncryptionKeyWrap[]> {
        const { organizationId, approvedByKeyId, pendingKeyId } = options;
        const levels = organizationId === null ? [null] : [organizationId, null];
        const keys: EncryptionKey[] = [];
        for (const level of levels) {
            keys.push(...(await EncryptionKey.getForLevel(level)));
        }
        const { approver } = await this.findKeys({
            keys,
            organizationId,
            approvedByKeyId,
            pendingKeyId,
        });

        const level = this.whereLevel(organizationId);
        const [rows] = await Database.select(
            'SELECT `data`.`id` AS `dataId`, `wrap`.`algorithm`, `wrap`.`wrappedKey` FROM `' +
                EncryptedData.table +
                '` AS `data` LEFT JOIN `' +
                EncryptedDataKey.table +
                '` AS `wrap` ON `wrap`.`dataId` = `data`.`id` AND `wrap`.`keyId` = ?' +
                level.sql,
            [approver.id, ...level.params],
            { nestTables: false },
        );

        return rows.map((row) => {
            if (typeof row.dataId !== 'string') {
                throw new Error('Expected the id of encrypted data');
            }
            if (typeof row.wrappedKey !== 'string' || typeof row.algorithm !== 'number') {
                // Every active key should have a wrap of every item. Approving would hide that
                // the new key cannot read this item.
                throw new SimpleError({
                    code: 'encrypted_data_missing_wrap',
                    message: `The approving key has no wrap of the encrypted data ${row.dataId}`,
                    human: $t(
                        'Deze sleutel kan niet alle versleutelde data openen, en kan daarom geen andere sleutel goedkeuren. Probeer het met een andere sleutel.',
                    ),
                    statusCode: 400,
                });
            }
            return EncryptionKeyWrap.create({
                dataId: row.dataId,
                algorithm: row.algorithm,
                wrappedKey: row.wrappedKey,
            });
        });
    }

    /**
     * @throws encrypted_data_changed when data was added or deleted since the wraps were fetched.
     * The challenge stays valid then, so the browser can send the missing wraps without asking
     * another touch.
     */
    static async approve(options: {
        organizationId: string | null;
        pendingKeyId: string;
        user: User;
        body: ApproveEncryptionKeyRequest;
    }): Promise<EncryptionKey> {
        const { organizationId, pendingKeyId, user, body } = options;

        const wraps = new Map<string, EncryptionKeyWrap>();
        for (const wrap of body.wraps) {
            wraps.set(wrap.dataId, wrap);
        }

        const result = await Database.beginTransaction(async () => {
            // First of all: from here on no data is stored and no key changes, and everything
            // read below is current
            const keys = await EncryptionKey.lockLevel(organizationId, 'update');
            if (organizationId !== null) {
                // A platform key that approves is saved below. Upgrading a shared lock then could deadlock.
                const isOfLevel = keys.some((key) => key.id === body.approvedByKeyId);
                keys.push(...(await EncryptionKey.lockLevel(null, isOfLevel ? 'share' : 'update')));
            }

            const { approver, pending } = await this.findKeys({
                keys,
                organizationId,
                approvedByKeyId: body.approvedByKeyId,
                pendingKeyId,
            });

            const challenge = await WebauthnChallenge.consumeForUser(
                user.id,
                WebauthnChallengePurpose.EncryptionKeyApproval,
            );
            const counter = challenge
                ? await WebauthnHelper.verifyAssertion(
                      body.response,
                      challenge,
                      {
                          rpId: approver.rpId,
                          credentialId: approver.credentialId,
                          // Not `publicKey`: that one is for encryption
                          publicKey: approver.credentialPublicKey,
                          counter: approver.counter,
                          transports: approver.transports,
                      },
                      { requireUserVerification: true },
                  )
                : null;
            if (counter === null) {
                // Returned instead of thrown: a failed proof uses up the challenge
                return null;
            }

            await this.assertWrapsMatch(organizationId, pending, wraps);
            await this.insertWraps(pending, [...wraps.values()]);

            approver.counter = counter;
            await approver.save();

            pending.approvedAt = new Date();
            pending.approvedByKeyId = approver.id;
            await pending.save();
            return { approver, pending };
        });

        if (!result) {
            throw new SimpleError({
                code: 'invalid_encryption_key_proof',
                message: 'Could not verify the security key that approves',
                human: $t('De beveiligingssleutel kon niet geverifieerd worden. Probeer opnieuw.'),
                statusCode: 400,
            });
        }

        await EncryptionKeyService.logKeyApproved(result.pending, result.approver, user);
        return result.pending;
    }

    /**
     * Picks both keys from the keys of the level and of the platform, and checks that the
     * authenticated user can approve with the approving key here.
     */
    private static async findKeys(options: {
        keys: EncryptionKey[];
        organizationId: string | null;
        approvedByKeyId: string;
        pendingKeyId: string;
    }): Promise<{ approver: EncryptionKey; pending: EncryptionKey }> {
        const { keys, organizationId } = options;

        const pending = keys.find(
            (k) => k.id === options.pendingKeyId && k.organizationId === organizationId,
        );
        if (!pending) {
            throw new SimpleError({
                code: 'encryption_key_not_found',
                message: 'Security key not found',
                human: $t('Deze beveiligingssleutel bestaat niet meer.'),
                statusCode: 404,
            });
        }
        if (pending.isActive) {
            throw new SimpleError({
                code: 'encryption_key_already_approved',
                message: 'This security key is already active',
                human: $t('Deze beveiligingssleutel is al goedgekeurd.'),
                statusCode: 400,
            });
        }

        const levels = await EncryptionKeyService.getUnlockableLevels();
        const approver = keys.find(
            (k) =>
                k.id === options.approvedByKeyId && k.isActive && levels.includes(k.organizationId),
        );
        if (!approver) {
            throw new SimpleError({
                code: 'encryption_key_cannot_approve',
                message: 'This user cannot approve with this security key',
                human: $t(
                    'Je kan deze beveiligingssleutel niet goedkeuren met de sleutel die je gebruikte. Gebruik een andere sleutel die al actief is.',
                ),
                statusCode: 403,
            });
        }
        return { approver, pending };
    }

    private static async assertWrapsMatch(
        organizationId: string | null,
        pending: EncryptionKey,
        wraps: Map<string, EncryptionKeyWrap>,
    ) {
        if ([...wraps.values()].some((wrap) => wrap.algorithm !== pending.algorithm)) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'wraps',
                message: 'A wrapped key has another algorithm than its key',
                human: $t('De beveiligingssleutel is ongeldig. Probeer opnieuw.'),
                statusCode: 400,
            });
        }

        for (const wrap of wraps.values()) {
            this.assertValidWrappedKey(wrap);
        }

        // Locked: deleting data does not wait for the lock on the keys
        const level = this.whereLevel(organizationId);
        const [rows] = await Database.select(
            'SELECT `data`.`id` FROM `' +
                EncryptedData.table +
                '` AS `data`' +
                level.sql +
                ' FOR SHARE',
            level.params,
            { nestTables: false },
        );
        if (
            rows.length !== wraps.size ||
            rows.some((row) => typeof row.id !== 'string' || !wraps.has(row.id))
        ) {
            throw new SimpleError({
                code: 'encrypted_data_changed',
                message: 'The wraps do not match the encrypted data: fetch the wraps again',
                human: $t(
                    'Er is ondertussen versleutelde data toegevoegd of verwijderd. Probeer opnieuw.',
                ),
                field: 'wraps',
                statusCode: 400,
            });
        }
    }

    private static async insertWraps(key: EncryptionKey, wraps: EncryptionKeyWrap[]) {
        for (let index = 0; index < wraps.length; index += INSERT_BATCH_SIZE) {
            await SQL.insert(EncryptedDataKey.table)
                .columns('id', 'dataId', 'keyId', 'algorithm', 'wrappedKey')
                .values(
                    ...wraps
                        .slice(index, index + INSERT_BATCH_SIZE)
                        .map((wrap) => [
                            uuidv4(),
                            wrap.dataId,
                            key.id,
                            wrap.algorithm,
                            wrap.wrappedKey,
                        ]),
                )
                .insert();
        }
    }

    /**
     * The data a key of the level has to read: a key of the platform reads the data of every
     * organization.
     */
    private static whereLevel(organizationId: string | null): { sql: string; params: string[] } {
        return organizationId === null
            ? { sql: '', params: [] }
            : { sql: ' WHERE `data`.`organizationId` = ?', params: [organizationId] };
    }

    /**
     * The server cannot open a wrap, so it cannot check that the pending key can. It only refuses one
     * that nobody could ever open.
     */
    private static assertValidWrappedKey(wrap: EncryptionKeyWrap) {
        try {
            validateWrappedKey(wrap.wrappedKey, wrap.algorithm);
        } catch (error) {
            if (!(error instanceof EncryptionError)) {
                throw error;
            }
            throw new SimpleError({
                code: 'invalid_encrypted_item',
                message: error.message,
                human: $t('De versleutelde gegevens zijn ongeldig. Probeer opnieuw.'),
                field: 'wraps',
                statusCode: 400,
            });
        }
    }
}
