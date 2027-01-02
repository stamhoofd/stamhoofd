import { column } from '@stamhoofd/node-database';
import { QueryableModel, SQLWhereSign } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

/**
 * A login at FOD Financiën that is not a connection yet. Stored in the database so the callback
 * works on any API server and survives a restart.
 *
 * Anyone can be sent a link to the login at FOD, so coming back from it is not enough. The browser
 * has to be the one that opened the `startTicket`, which gave it a cookie with the `browserKey`.
 * That link can be sent to someone too, so the connection is only made when the user who started
 * the login also presents the `completionKey`, which only that browser received.
 */
export class BelcotaxOidcLogin extends QueryableModel {
    static table = 'belcotax_oidc_logins';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    state: string;

    @column({ type: 'string' })
    nonce: string;

    @column({ type: 'string' })
    codeVerifier: string;

    /**
     * Null for a connection of the platform
     */
    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    /**
     * The company the login was started for: the ID token has to name the same one
     */
    @column({ type: 'string' })
    companyNumber: string;

    @column({ type: 'string' })
    userId: string;

    /**
     * Page of the dashboard the browser returns to
     */
    @column({ type: 'string' })
    redirectUri: string;

    /**
     * Returned unchanged to the dashboard, so it can check it started this login
     */
    @column({ type: 'string' })
    spaState: string;

    /**
     * In the link that sends the browser to FOD, because a link can't show who is signed in
     */
    @column({ type: 'string' })
    startTicket: string;

    /**
     * The cookie of the browser that opened the link with the ticket. Null until then.
     */
    @column({ type: 'string', nullable: true })
    browserKey: string | null = null;

    /**
     * When the browser came back from FOD: the state only works once
     */
    @column({ type: 'datetime', nullable: true })
    usedAt: Date | null = null;

    @column({ type: 'string', nullable: true })
    completionKey: string | null = null;

    /**
     * What the connection gets once the login is completed
     */
    @column({ type: 'string', nullable: true })
    refreshToken: string | null = null;

    @column({ type: 'datetime', nullable: true })
    validUntil: Date | null = null;

    @column({ type: 'string', nullable: true })
    representativeName: string | null = null;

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

    static async getByState(state: string): Promise<BelcotaxOidcLogin | null> {
        return state ? await this.select().where('state', state).first(false) : null;
    }

    static async getByStartTicket(startTicket: string): Promise<BelcotaxOidcLogin | null> {
        return startTicket
            ? await this.select().where('startTicket', startTicket).first(false)
            : null;
    }

    /**
     * Ties the login to the browser that opened the link: false when the ticket expired or was
     * used already. The browser has until `expiresAt` to come back from FOD.
     */
    async start(browserKey: string, expiresAt: Date): Promise<boolean> {
        const { changedRows } = await BelcotaxOidcLogin.update()
            .set('browserKey', browserKey)
            .set('expiresAt', expiresAt)
            .where('id', this.id)
            .where('browserKey', null)
            .where('expiresAt', SQLWhereSign.Greater, new Date())
            .update();
        return changedRows === 1;
    }

    /**
     * Whether the callback may use this login: false when it expired or was used already. Of two
     * callbacks with the same state, only one gets it.
     */
    async claim(): Promise<boolean> {
        const now = new Date();
        const { changedRows } = await BelcotaxOidcLogin.update()
            .set('usedAt', now)
            .where('id', this.id)
            .where('usedAt', null)
            .where('expiresAt', SQLWhereSign.Greater, now)
            .update();
        return changedRows === 1;
    }

    /**
     * Returns the login that came back from FOD with this key and removes it, or null when it is
     * unknown, expired or started by someone else.
     */
    static async complete(
        completionKey: string,
        { userId, organizationId }: { userId: string; organizationId: string | null },
    ): Promise<BelcotaxOidcLogin | null> {
        if (!completionKey) {
            return null;
        }
        const login = await this.select()
            .where('completionKey', completionKey)
            .where('userId', userId)
            .where('organizationId', organizationId)
            .where('expiresAt', SQLWhereSign.Greater, new Date())
            .first(false);
        if (!login) {
            return null;
        }
        const { affectedRows } = await this.delete().where('id', login.id).delete();
        return affectedRows === 1 ? login : null;
    }

    static async deleteExpired(): Promise<number> {
        const { affectedRows } = await this.delete()
            .where('expiresAt', SQLWhereSign.LessEqual, new Date())
            .delete();
        return affectedRows;
    }
}
