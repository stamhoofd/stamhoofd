import { column } from '@stamhoofd/node-database';
import { QueryableModel, SQLWhereSign } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

/**
 * What a challenge was issued for. A challenge is only ever accepted for the purpose it was
 * created with: a passkey is a login method, a security key protects encrypted data.
 */
export enum WebauthnChallengePurpose {
    PasskeyRegistration = 'passkey-registration',
    EncryptionKey = 'encryption-key',
    EncryptionKeyApproval = 'encryption-key-approval',
}

/**
 * A short-lived, single-use WebAuthn challenge for a logged-in user, kept server-side so
 * the response can be verified against it.
 */
export class WebauthnChallenge extends QueryableModel {
    static table = 'webauthn_challenges';
    static EXPIRY_MS = 10 * 60 * 1000;

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    userId: string;

    @column({ type: 'string' })
    challenge: string;

    @column({ type: 'string' })
    purpose: WebauthnChallengePurpose;

    @column({ type: 'datetime' })
    expiresAt: Date;

    @column({
        type: 'datetime',
        beforeSave(old?: any) {
            if (old !== undefined) {
                return old;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    static async createFor(
        userId: string,
        challenge: string,
        purpose: WebauthnChallengePurpose,
    ): Promise<WebauthnChallenge> {
        // Only keep one pending challenge per user and purpose
        await this.delete().where('userId', userId).where('purpose', purpose);

        const model = new WebauthnChallenge();
        model.userId = userId;
        model.challenge = challenge;
        model.purpose = purpose;
        model.expiresAt = new Date(Date.now() + WebauthnChallenge.EXPIRY_MS);
        await model.save();
        return model;
    }

    static async deleteForUser(userId: string): Promise<void> {
        await this.delete().where('userId', userId);
    }

    isExpired(): boolean {
        return this.expiresAt < new Date();
    }

    /**
     * Remove every expired challenge. A registration that was started and then abandoned
     * leaves a row behind that nothing else cleans up.
     */
    static async deleteExpired(): Promise<number> {
        const { affectedRows } = await this.delete()
            .where('expiresAt', SQLWhereSign.Less, new Date())
            .delete();
        return affectedRows;
    }

    /**
     * Consume the pending challenge of a user for this purpose. Returns the challenge
     * string, or undefined if none valid. Always deletes the row.
     */
    static async consumeForUser(
        userId: string,
        purpose: WebauthnChallengePurpose,
    ): Promise<string | undefined> {
        const model = await this.select()
            .where('userId', userId)
            .where('purpose', purpose)
            .first(false);
        if (!model) {
            return undefined;
        }
        // Only the request that deletes the row may use it: another one can have read it too
        const { affectedRows } = await this.delete().where('id', model.id).delete();
        return affectedRows === 1 && !model.isExpired() ? model.challenge : undefined;
    }
}
