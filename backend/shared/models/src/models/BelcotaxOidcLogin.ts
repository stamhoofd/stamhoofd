import { column } from '@stamhoofd/node-database';
import { QueryableModel, SQLWhereSign } from '@stamhoofd/node-sql';
import { v4 as uuidv4 } from 'uuid';

/**
 * A login at FOD Financiën that was started and did not come back yet. Stored in the database
 * so the callback works on any API server and survives a restart.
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

    /**
     * Returns the login for this state and removes it, or null when it is unknown, expired or
     * already used. Of two callbacks with the same state, only one gets it.
     */
    static async consume(state: string): Promise<BelcotaxOidcLogin | null> {
        if (!state) {
            return null;
        }
        const login = await this.select().where('state', state).first(false);
        if (!login) {
            return null;
        }
        const { affectedRows } = await this.delete()
            .where('state', state)
            .andWhere('expiresAt', SQLWhereSign.Greater, new Date())
            .delete();
        return affectedRows === 1 ? login : null;
    }

    static async deleteExpired(): Promise<number> {
        const { affectedRows } = await this.delete()
            .where('expiresAt', SQLWhereSign.LessEqual, new Date())
            .delete();
        return affectedRows;
    }
}
