import { SimpleError } from '@stamhoofd/common-errors';
import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import { FiscalOrganiser } from '@stamhoofd/structures';
import {
    BelcotaxConnection as BelcotaxConnectionStruct,
    getBelcotaxCompanyNumber,
} from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { v4 as uuidv4 } from 'uuid';

import type { DocumentTemplate } from './DocumentTemplate.js';

/**
 * Consent of a company (KBO number) to let us call the Belcotax API on its behalf.
 * Tokens are stored unencrypted, like the credentials of the other integrations.
 */
export class BelcotaxConnection extends QueryableModel {
    static table = 'belcotax_connections';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    /**
     * Null for the platform, which submits for associations without a KBO number
     */
    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    /**
     * 10 digits, without separators
     */
    @column({ type: 'string' })
    companyNumber: string;

    /**
     * Single use: every refresh returns a new one. Null once FOD refused it, so a legal
     * representative has to log in again.
     */
    @column({ type: 'string', nullable: true })
    refreshToken: string | null = null;

    @column({ type: 'datetime' })
    validUntil: Date;

    @column({ type: 'string' })
    representativeName = '';

    /**
     * When a legal representative last logged in at FOD Financiën. Refreshing the tokens does not
     * change it.
     */
    @column({ type: 'datetime' })
    connectedAt: Date = new Date();

    /**
     * The user who started the connection in Stamhoofd
     */
    @column({ type: 'string', nullable: true })
    userId: string | null = null;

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

    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
        skipUpdate: true,
    })
    updatedAt: Date;

    get hasAuthProblem() {
        return this.refreshToken === null || this.validUntil < new Date();
    }

    static async getFor(organizationId: string | null, companyNumber: string) {
        return await BelcotaxConnection.select()
            .where('organizationId', organizationId)
            .andWhere('companyNumber', companyNumber)
            .first(false);
    }

    /**
     * The organization sends the certificates of a template with the company number of its organiser. Without company
     * number, the platform sends them.
     */
    static async getForTemplate(template: DocumentTemplate) {
        const given = FiscalOrganiser.getCompanyNumber(template.settings.fieldAnswers);
        if (given) {
            const companyNumber = getBelcotaxCompanyNumber({ companyNumber: given });
            return companyNumber ? await this.getFor(template.organizationId, companyNumber) : null;
        }
        return await BelcotaxConnection.select()
            .where('organizationId', null)
            .orderBy('createdAt')
            .first(false);
    }

    /**
     * The unique index on (organizationId, companyNumber) allows several rows with a null
     * organizationId, so the database can't keep one platform connection per company number.
     */
    async save() {
        if (this.organizationId === null) {
            const existing = await BelcotaxConnection.getFor(null, this.companyNumber);
            if (existing && existing.id !== this.id) {
                throw new SimpleError({
                    code: 'belcotax_duplicate_connection',
                    message: `The platform already has a Belcotax connection for ${this.companyNumber}`,
                    statusCode: 400,
                });
            }
        }
        return await super.save();
    }

    getStructure() {
        return BelcotaxConnectionStruct.create({
            id: this.id,
            organizationId: this.organizationId,
            companyNumber: this.companyNumber,
            representativeName: this.representativeName,
            connectedAt: this.connectedAt,
            validUntil: this.validUntil,
            hasAuthProblem: this.hasAuthProblem,
            createdAt: this.createdAt,
        });
    }
}
