import { DataRetentionPlan, DataRetentionPlannedItem } from '@stamhoofd/models';
import type { SQLFilterCompiler, SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createExistsFilter,
    SQL,
    SQLNull,
    SQLScalar,
    SQLValueType,
    SQLWhereEqual,
    SQLWhereOr,
    SQLWhereSign,
} from '@stamhoofd/node-sql';
import type { DataRetentionObjectType } from '@stamhoofd/structures';

import { Context } from '../helpers/Context.js';
import { TenantContext } from '../helpers/TenantContext.js';

const table = DataRetentionPlannedItem.table;
const partsTable = DataRetentionPlannedItem.partsTable;
const plansTable = DataRetentionPlan.table;

const plannedItemFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    ...(['planId', 'action', 'key', 'cancelReason'] as const).map(
        (column) =>
            [
                column,
                createColumnFilter({
                    expression: SQL.column(table, column),
                    type: SQLValueType.String,
                    nullable: column === 'key' || column === 'cancelReason',
                }),
            ] as const,
    ),
    [
        'heldBy',
        createColumnFilter({
            expression: SQL.column(table, 'heldBy'),
            type: SQLValueType.JSONArray,
            nullable: true,
        }),
    ],
]);

function getVisiblePlanLevels(): (string | null)[] {
    const levels: (string | null)[] = [];
    if (Context.organization) {
        levels.push(Context.organization.id);
    }
    if (Context.auth.hasPlatformFullAccess()) {
        levels.push(null);
    }
    return levels;
}

/**
 * Whether the object is in a plan of the data retention terms, e.g.
 * { dataRetentionPlannedItems: { $elemMatch: { planId, action, key, heldBy: null, cancelReason: null } } }.
 * Only matches the plan of the organization in scope, and the plan of the platform for platform administrators with full
 * access, who see that plan. The items of another plan tell why they are held, e.g. by open balances in other
 * organizations.
 * Only tells which objects are in a plan: the endpoint of the table still decides which objects the user can see.
 */
export function createDataRetentionPlannedItemsFilter(
    objectType: DataRetentionObjectType,
    parentTable: string,
    {
        throughParts = false,
    }: {
        /**
         * For a planned item about several objects (a payment group): match the object through the parts of the item.
         */
        throughParts?: boolean;
    } = {},
): SQLFilterCompiler {
    return (filter, parentCompiler, key) => {
        const levels = getVisiblePlanLevels();
        if (levels.length === 0) {
            throw Context.auth.error({
                message: 'Filtering on ' + key + ' requires access to a data retention plan',
            });
        }
        const query = SQL.select()
            .from(SQL.table(table))
            .join(
                SQL.join(SQL.table(plansTable))
                    .where(SQL.column(plansTable, 'id'), SQL.column(table, 'planId'))
                    .where(SQL.column(plansTable, 'tenantId'), TenantContext.currentOrRoot.tenantId)
                    .where(
                        new SQLWhereOr(
                            levels.map(
                                (organizationId) =>
                                    new SQLWhereEqual(
                                        SQL.column(plansTable, 'organizationId'),
                                        SQLWhereSign.Equal,
                                        organizationId === null
                                            ? new SQLNull()
                                            : new SQLScalar(organizationId),
                                    ),
                            ),
                        ),
                    ),
            )
            .where(SQL.column(table, 'objectType'), objectType);
        if (throughParts) {
            query
                .join(
                    SQL.join(SQL.table(partsTable)).where(
                        SQL.column(partsTable, 'plannedItemId'),
                        SQL.column(table, 'id'),
                    ),
                )
                .where(SQL.column(partsTable, 'objectId'), SQL.column(parentTable, 'id'));
        } else {
            query.where(SQL.column(table, 'objectId'), SQL.column(parentTable, 'id'));
        }
        return createExistsFilter(query, plannedItemFilterCompilers)(filter, parentCompiler, key);
    };
}
