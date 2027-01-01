import { Order } from '@stamhoofd/models';
import type { SQLFilterCompiler, SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createJoinedRelationFilter,
    SQL,
    SQLCount,
    SQLIf,
    SQLSubQuery,
    SQLValueType,
    SQLWhereSign,
} from '@stamhoofd/node-sql';
import { OrderStatus, WebshopStatus, WebshopTicketType, WebshopType } from '@stamhoofd/structures';
import { Context } from '../helpers/Context.js';
import { SQLTranslatedString } from '../helpers/SQLTranslatedString.js';
import { organizationFilterCompilers } from './organizations.js';

export const organizationJoin = SQL.join('organizations').where(
    SQL.column('organizations', 'id'),
    SQL.column('webshops', 'organizationId'),
);

const webshopMeta = SQL.column('webshops', 'meta');

const seatingPlanCount = SQL.coalesce(
    SQL.jsonLength(webshopMeta, '$.value.seatingPlans'),
    SQL.scalar(0),
);

/**
 * Webshops that were last saved before the type existed don't have one in the database.
 * This is the same default as the upgrade of WebshopMetaData.type.
 */
const webshopType = SQL.coalesce(
    SQL.jsonValue(webshopMeta, '$.value.type', 'CHAR'),
    new SQLIf(
        SQL.jsonValue(webshopMeta, '$.value.ticketType', 'CHAR'),
        SQL.scalar(WebshopTicketType.Tickets),
    )
        .then(
            new SQLIf(seatingPlanCount, SQLWhereSign.Greater, 0)
                .then(WebshopType.Performance)
                .else(WebshopType.Event),
        )
        .else(WebshopType.Webshop),
);

/**
 * A webshop without a closing date never closes, so it closes after any date.
 */
function compareClosingDate(compiler: SQLFilterCompiler): SQLFilterCompiler {
    return (filter, parentCompiler, key) => {
        const runner = compiler(filter, parentCompiler, key);
        return (
            runner &&
            (() =>
                runner({
                    expression: SQL.coalesce(
                        SQL.jsonValue(webshopMeta, '$.value.availableUntil', 'SIGNED'),
                        SQL.scalar(Number.MAX_SAFE_INTEGER),
                    ),
                    type: SQLValueType.DateNumber,
                    nullable: false,
                }))
        );
    };
}

const closingDateCompilers: SQLFilterDefinitions = new Map(baseSQLFilterCompilers);
for (const operator of ['$lt', '$lte', '$gt', '$gte']) {
    closingDateCompilers.set(
        operator,
        compareClosingDate(baseSQLFilterCompilers.get(operator) as SQLFilterCompiler),
    );
}

/**
 * The same orders as GetWebshopsEndpoint.getOrderCounts
 */
const orderCount = new SQLSubQuery(
    SQL.select(new SQLCount())
        .from(SQL.table(Order.table))
        .where(SQL.column(Order.table, 'webshopId'), SQL.column('webshops', 'id'))
        .whereNot(SQL.column(Order.table, 'number'), null)
        .whereNot(SQL.column(Order.table, 'status'), OrderStatus.Deleted),
);

export const webshopFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'id',
        createColumnFilter({
            expression: SQL.column('webshops', 'id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'organizationId',
        createColumnFilter({
            expression: SQL.column('webshops', 'organizationId'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'name',
        createColumnFilter({
            expression: new SQLTranslatedString(webshopMeta, '$.value.name'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
    [
        'status',
        createColumnFilter({
            // Webshops that were last saved before the status existed are open
            expression: SQL.coalesce(
                SQL.jsonValue(webshopMeta, '$.value.status', 'CHAR'),
                SQL.scalar(WebshopStatus.Open),
            ),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'type',
        createColumnFilter({
            expression: webshopType,
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'hasSeatingPlan',
        createColumnFilter({
            expression: new SQLIf(seatingPlanCount, SQLWhereSign.Greater, 0).then(1).else(0),
            type: SQLValueType.Boolean,
            nullable: false,
        }),
    ],
    [
        'openAt',
        createColumnFilter({
            expression: SQL.jsonExtract(webshopMeta, '$.value.openAt'),
            type: SQLValueType.JSONDate,
            nullable: true,
        }),
    ],
    [
        'availableUntil',
        createColumnFilter(
            {
                expression: SQL.jsonExtract(webshopMeta, '$.value.availableUntil'),
                type: SQLValueType.JSONDate,
                nullable: true,
            },
            closingDateCompilers,
        ),
    ],
    [
        'orderCount',
        createColumnFilter({
            expression: orderCount,
            type: SQLValueType.Number,
            nullable: false,
            checkPermission: async () => {
                // Organization admins can count webshops they have no access to, so they could derive its order count
                if (Context.organization) {
                    throw Context.auth.error();
                }
            },
        }),
    ],
    ['organization', createJoinedRelationFilter(organizationJoin, organizationFilterCompilers)],
    [
        'createdAt',
        createColumnFilter({
            expression: SQL.column('createdAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
]);
