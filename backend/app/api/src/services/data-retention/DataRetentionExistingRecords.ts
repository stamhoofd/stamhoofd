import { Group, Organization, Platform, Webshop } from '@stamhoofd/models';
import { SQL, SQLOrderBy, SQLWhereSign } from '@stamhoofd/node-sql';
import type { RecordCategory } from '@stamhoofd/structures';
import { getDataRetentionWebshopEntry } from '@stamhoofd/structures';

const BATCH_SIZE = 200;

/**
 * The ids of every question that still exists somewhere: at the platform (also in its default age groups), an organization,
 * a group of any period, a webshop or a product. Disabled questions still exist. Questions of deleted groups do not.
 *
 * A member has answers from different organizations, so answers are compared with all questions, not only those of one
 * organization. Otherwise the answer to a question of organization B would be erased in the plan of organization A.
 *
 * Questions of documents, event notifications and organizations (OrganizationLevelRecordsConfiguration) are left out:
 * their answers are not stored on members, registrations or orders.
 *
 * Like DataRetentionFactsLoader, this is not filtered on the tenant.
 */
export class DataRetentionExistingRecords {
    private constructor(private readonly ids: Set<string>) {}

    has(recordId: string): boolean {
        return this.ids.has(recordId);
    }

    static async load(): Promise<DataRetentionExistingRecords> {
        const ids = new Set<string>();
        const add = (categories: RecordCategory[]) => {
            for (const category of categories) {
                for (const record of category.getAllRecords()) {
                    ids.add(record.id);
                }
            }
        };

        const platform = await Platform.getSharedStruct();
        add(platform.config.recordsConfiguration.recordCategories);
        for (const ageGroup of platform.config.defaultAgeGroups) {
            add(ageGroup.recordsConfiguration.recordCategories);
        }

        for await (const organization of iterate<Organization>((cursor) =>
            Organization.select('id', 'meta').where('id', SQLWhereSign.Greater, cursor),
        )) {
            add(organization.meta.recordsConfiguration.recordCategories);
        }

        for await (const group of iterate<Group>((cursor) =>
            Group.select('id', 'settings')
                .where('id', SQLWhereSign.Greater, cursor)
                .where('deletedAt', null),
        )) {
            add(group.settings.recordsConfiguration.recordCategories);
            add(group.settings.recordCategories);
        }

        for await (const webshop of iterate<Webshop>((cursor) =>
            Webshop.select('id', 'meta', 'products').where('id', SQLWhereSign.Greater, cursor),
        )) {
            add(getDataRetentionWebshopEntry(webshop).recordCategories);
        }

        return new DataRetentionExistingRecords(ids);
    }
}

/**
 * Selects in batches in id order, so large JSON columns are never all in memory at once.
 */
async function* iterate<T extends { id: string }>(
    query: (cursor: string) => {
        orderBy(orderBy: SQLOrderBy): { limit(limit: number): { fetch(): Promise<T[]> } };
    },
): AsyncGenerator<T> {
    let cursor = '';
    while (true) {
        const rows = await query(cursor)
            .orderBy(new SQLOrderBy({ column: SQL.column('id'), direction: 'ASC' }))
            .limit(BATCH_SIZE)
            .fetch();
        if (rows.length === 0) {
            return;
        }
        yield* rows;
        cursor = rows[rows.length - 1].id;
    }
}
