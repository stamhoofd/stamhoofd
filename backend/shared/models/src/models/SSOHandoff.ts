import { column } from '@stamhoofd/node-database';
import { QueryableModel, SQL, SQLWhereSign } from '@stamhoofd/node-sql';
import type { LoginProviderType, SessionClientType, SessionMetaData } from '@stamhoofd/structures';
import { createHash } from 'node:crypto';

/** Pending sign-in state shared between the redirect and the provider callback. */
export type SSOSessionContext = {
    expires: Date;
    code_verifier: string;
    state: string;
    nonce: string;
    redirectUri: string;
    spaState: string;
    providerType: LoginProviderType;
    organizationId?: string | null;
    clientType: SessionClientType;
    sessionMetaData?: SessionMetaData;

    /** Link this method to an existing user instead of creating a new token. */
    userId?: string | null;

    /** Session to mark fresh once the provider confirms the identity of `userId`. */
    reauthenticateAccessToken?: string | null;
};

type SSOAuthToken = {
    userId: string;
    /** The session that requested reauthentication, or null for sessionless callers. */
    accessToken: string | null;
};

/** Short-lived SSO state that any API process can retrieve using the browser's opaque token. */
export class SSOHandoff extends QueryableModel {
    static table = 'sso_handoffs';

    @column({ primary: true, type: 'string' })
    id: string;

    @column({ type: 'string', nullable: true })
    authTokenUserId: string | null = null;

    @column({ type: 'string' })
    payload: string;

    @column({ type: 'datetime' })
    expiresAt: Date;

    private static handoffId(kind: 'auth' | 'session', value: string) {
        return createHash('sha256').update(kind).update(value).digest('hex');
    }

    /** Replace the user's previous linking token while keeping browser sign-ins independent. */
    static async store(value: string, data: SSOAuthToken | SSOSessionContext) {
        const now = new Date();
        await this.delete().where('expiresAt', SQLWhereSign.Less, now);

        const linking = 'accessToken' in data;
        const id = this.handoffId(linking ? 'auth' : 'session', value);
        const expiresAt = linking ? new Date(now.getTime() + 5 * 60_000) : data.expires;
        await this.insert()
            .columns('id', 'authTokenUserId', 'payload', 'expiresAt')
            .values([id, linking ? data.userId : null, JSON.stringify(data), expiresAt])
            .as('incoming')
            .onDuplicateKeyUpdate(
                SQL.assignment('id', SQL.column('incoming', 'id')),
                SQL.assignment('payload', SQL.column('incoming', 'payload')),
                SQL.assignment('expiresAt', SQL.column('incoming', 'expiresAt')),
            )
            .insert();
    }

    private static getActive(id: string) {
        return this.select()
            .where('id', id)
            .andWhere('expiresAt', SQLWhereSign.GreaterEqual, new Date())
            .first(false);
    }

    /** Only the request that deletes the still-current, unexpired token receives its payload. */
    static async consumeAuthToken(token: string): Promise<SSOAuthToken | null> {
        const id = this.handoffId('auth', token);
        const handoff = await this.getActive(id);
        if (!handoff) {
            return null;
        }
        const { affectedRows } = await this.delete()
            .where('id', id)
            .where('expiresAt', SQLWhereSign.GreaterEqual, new Date())
            .delete();
        return affectedRows === 1 ? (JSON.parse(handoff.payload) as SSOAuthToken) : null;
    }

    /** Read a pending sign-in without consuming it. */
    static async getSession(sessionId: string): Promise<SSOSessionContext | null> {
        const handoff = await this.getActive(this.handoffId('session', sessionId));
        if (!handoff) {
            return null;
        }
        const session = JSON.parse(handoff.payload) as SSOSessionContext;
        session.expires = handoff.expiresAt;
        return session;
    }
}
