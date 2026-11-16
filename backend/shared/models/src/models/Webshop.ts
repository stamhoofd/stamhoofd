import type { ManyToOneRelation } from '@stamhoofd/node-database';
import { column, Database } from '@stamhoofd/node-database';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { QueryableModel, SQL } from '@stamhoofd/node-sql';
import {
    Category,
    DNSRecordStatus,
    Product,
    WebshopMetaData,
    WebshopPrivateMetaData,
    WebshopServerMetaData,
} from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';
import { validateDNSRecords } from '../helpers/DNSValidator.js';
import type { Organization } from './Organization.js';

export class Webshop extends QueryableModel {
    static table = 'webshops';

    // Columns
    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    organizationId: string;

    // A custom domain name that is used to host the webshop application (should be unique)
    // E.g. webshop.scoutswetteren.be
    @column({ type: 'string', nullable: true })
    domain: string | null = null;

    // If a domain is used, the optional suffix on that domain
    // E.g. webshop.scoutswetteren.be/wafelbak
    @column({ type: 'string', nullable: true })
    domainUri: string | null = null;

    // Unique representation of this webshop from a string, that is used to provide the default domains
    // in shop.stamhoofd.be/uri, and stamhoofd.be/shop/uri
    @column({ type: 'string' })
    uri: string;

    // Old uri format, which was only unique on a per-organization basis
    // in org.stamhoofd.shop/legacyUri
    @column({ type: 'string', nullable: true })
    legacyUri: string | null = null;

    /**
     * Public meta data
     */
    @column({ type: 'json', decoder: WebshopMetaData })
    meta: WebshopMetaData = WebshopMetaData.create({});

    /**
     * Data only accessible by the owners / users with special permissions
     */
    @column({ type: 'json', decoder: WebshopPrivateMetaData })
    privateMeta: WebshopPrivateMetaData = WebshopPrivateMetaData.create({});

    /**
     * Data only accessible by the server
     */
    @column({ type: 'json', decoder: WebshopServerMetaData })
    serverMeta: WebshopServerMetaData = WebshopServerMetaData.create({});

    /**
     * Contains all the products
     */
    @column({ type: 'json', decoder: new ArrayDecoder(Product) })
    products: Product[] = [];

    /**
     * Contains all the categories in the right order
     */
    @column({ type: 'json', decoder: new ArrayDecoder(Category) })
    categories: Category[] = [];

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

    static organization: ManyToOneRelation<'organization', Organization>;

    // Methods
    static async getByLegacyURI(organizationId: string, uri: string): Promise<Webshop | undefined> {
        const [rows] = await Database.select(
            `SELECT ${this.getDefaultSelect()} FROM ${this.table} WHERE \`organizationId\` = ? AND \`legacyUri\` = ? LIMIT 1`,
            [organizationId, uri],
        );

        if (rows.length == 0) {
            return undefined;
        }

        // Read member + address from first row
        return this.fromRow(rows[0][this.table]);
    }

    // Methods
    static async getByURI(uri: string): Promise<Webshop | undefined> {
        const [rows] = await Database.select(
            `SELECT ${this.getDefaultSelect()} FROM ${this.table} WHERE \`uri\` = ? LIMIT 1`,
            [uri],
        );

        if (rows.length == 0) {
            return undefined;
        }

        // Read member + address from first row
        return this.fromRow(rows[0][this.table]);
    }

    // Methods
    static async getByDomainOnly(host: string): Promise<Webshop[]> {
        const [rows] = await Database.select(
            `SELECT ${this.getDefaultSelect()} FROM ${this.table} WHERE \`domain\` = ? LIMIT 200`,
            [host],
        );

        // Read member + address from first row
        return this.fromRows(rows, this.table);
    }

    /**
     * Whether any webshop uses this domain, optionally only counting webshops of one organization,
     * webshops of all other organizations, or webshops where the domain is active.
     */
    static async isDomainUsed(
        domain: string,
        options: { organizationId?: string; otherThanOrganizationId?: string; active?: true } = {},
    ): Promise<boolean> {
        const query = SQL.select(SQL.column('id'))
            .from(SQL.table(this.table))
            .where('domain', domain);

        if (options.organizationId !== undefined) {
            query.where('organizationId', options.organizationId);
        }

        if (options.otherThanOrganizationId !== undefined) {
            query.whereNot('organizationId', options.otherThanOrganizationId);
        }

        if (options.active) {
            query.where(SQL.jsonValue(SQL.column('meta'), '$.value.domainActive', 'UNSIGNED'), 1);
        }

        return (await query.first(false)) !== null;
    }

    // Methods
    static async getByDomain(host: string, uri: string | null): Promise<Webshop | undefined> {
        if (uri === null || uri.length == 0) {
            const [rows] = await Database.select(
                `SELECT ${this.getDefaultSelect()} FROM ${this.table} WHERE \`domain\` = ? AND (\`domainUri\` is null OR \`domainUri\` = "") LIMIT 1`,
                [host],
            );

            if (rows.length == 0) {
                return undefined;
            }

            // Read member + address from first row
            return this.fromRow(rows[0][this.table]);
        }
        const [rows] = await Database.select(
            `SELECT ${this.getDefaultSelect()} FROM ${this.table} WHERE \`domain\` = ? AND \`domainUri\` = ? LIMIT 1`,
            [host, uri],
        );

        if (rows.length == 0) {
            return undefined;
        }

        // Read member + address from first row
        return this.fromRow(rows[0][this.table]);
    }

    // Return the location of the webshop
    getHost(this: Webshop & { organization: Organization }) {
        if (this.domain && this.meta.domainActive) {
            if (this.domainUri) {
                return this.domain + '/' + this.domainUri;
            }
            return this.domain;
        }

        if (!STAMHOOFD.domains.webshop) {
            throw new Error('No webshop domains configured');
        }

        const domain =
            STAMHOOFD.domains.webshop[this.organization.address.country] ??
            STAMHOOFD.domains.webshop[''];
        return domain + '/' + this.uri;
    }

    async updateDNSRecords(background = false) {
        // Check initial status
        let isValidRecords = true;
        for (const record of this.privateMeta.dnsRecords) {
            if (record.status !== DNSRecordStatus.Valid) {
                isValidRecords = false;
            }
        }

        let { allValid } = await validateDNSRecords(this.privateMeta.dnsRecords);

        if (STAMHOOFD.environment === 'development' || STAMHOOFD.environment === 'staging') {
            allValid = true;
        }

        if (allValid) {
            if (!this.meta.domainActive && background) {
                // TODO: send an email
                // + prevent ping pong emails when the dns is not workign properly
            }
            this.meta.domainActive = true;
        } else {
            this.meta.domainActive = false;
        }
        await this.save();
    }
}
