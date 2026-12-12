import { column } from '@stamhoofd/node-database';
import { QueryableModel, SQLWhereSign } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

/**
 * - passkey-registration: the challenge of a pending login passkey registration
 * - encryption-key-proof: a challenge to prove access to the private key of an organization
 *   or platform security key
 */
export type WebauthnChallengePurpose = 'passkey-registration' | 'encryption-key-proof';

/**
 * A short-lived, single-use challenge for a logged-in user, kept server-side so the
 * response can be verified against it. A user has at most one pending challenge per purpose.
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
    purpose: WebauthnChallengePurpose;

    @column({ type: 'string' })
    challenge: string;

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
        purpose: WebauthnChallengePurpose,
        challenge: string,
    ): Promise<WebauthnChallenge> {
        // A new challenge supersedes the previous one of the same purpose
        await this.deleteForUserAndPurpose(userId, purpose);

        const model = new WebauthnChallenge();
        model.userId = userId;
        model.purpose = purpose;
        model.challenge = challenge;
        model.expiresAt = new Date(Date.now() + WebauthnChallenge.EXPIRY_MS);
        await model.save();
        return model;
    }

    /**
     * Removes the challenges of every purpose.
     */
    static async deleteForUser(userId: string): Promise<void> {
        await this.delete().where('userId', userId);
    }

    static async deleteForUserAndPurpose(
        userId: string,
        purpose: WebauthnChallengePurpose,
    ): Promise<void> {
        await this.delete().where('userId', userId).where('purpose', purpose);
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
     * Claim the pending challenge of a user for a purpose. Always deletes it. Returns undefined
     * when there is none, when it expired, or when another request claimed it first: a challenge
     * may only be used once, even when two requests arrive at the same time.
     */
    static async consume(
        userId: string,
        purpose: WebauthnChallengePurpose,
    ): Promise<WebauthnChallenge | undefined> {
        const model = await this.select()
            .where('userId', userId)
            .where('purpose', purpose)
            .first(false);
        if (!model) {
            return undefined;
        }

        const { affectedRows } = await this.delete().where('id', model.id);
        if (affectedRows !== 1 || model.isExpired()) {
            return undefined;
        }
        return model;
    }
}
