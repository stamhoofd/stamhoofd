import { Payment, Ticket } from '@stamhoofd/models';
import type { SQLExpression, SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createExistsFilter,
    createWildcardColumnFilter,
    SQL,
    SQLCast,
    SQLConcat,
    SQLCount,
    SQLIf,
    SQLJsonExtract,
    SQLJsonUnquote,
    SQLMin,
    SQLScalar,
    SQLSum,
    SQLValueType,
} from '@stamhoofd/node-sql';
import { OrderStatus, PaymentStatus } from '@stamhoofd/structures';
import { paymentFilterCompilers } from './payments.js';

export const orderFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    // only backend (not useful to filter on these in the frontend)
    [
        'organizationId',
        createColumnFilter({
            expression: SQL.column('organizationId'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'updatedAt',
        createColumnFilter({
            expression: SQL.column('updatedAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],

    // frontend and backend
    [
        'webshopId',
        createColumnFilter({
            expression: SQL.column('webshopId'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'id',
        createColumnFilter({
            expression: SQL.column('id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'timeSlotEndTime',
        createColumnFilter({
            // Stored as a number (minutes since midnight), so it must be typed as a JSON number to allow
            // numeric comparisons and to match the in-memory filter.
            expression: SQL.jsonExtract(SQL.column('data'), '$.value.timeSlot.endTime'),
            type: SQLValueType.JSONNumber,
            nullable: true,
        }),
    ],
    [
        'timeSlotStartTime',
        createColumnFilter({
            // Stored as a number (minutes since midnight), so it must be typed as a JSON number to allow
            // numeric comparisons and to match the in-memory filter.
            expression: SQL.jsonExtract(SQL.column('data'), '$.value.timeSlot.startTime'),
            type: SQLValueType.JSONNumber,
            nullable: true,
        }),
    ],
    [
        'createdAt',
        createColumnFilter({
            expression: SQL.column('createdAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
    [
        'number',
        createColumnFilter({
            expression: SQL.column('number'),
            type: SQLValueType.Number,
            nullable: true,
        }),
    ],
    [
        'status',
        createColumnFilter({
            expression: SQL.column('status'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'paymentMethod',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('data'), '$.value.paymentMethod'),
            type: SQLValueType.JSONString,
            nullable: false,
        }),
    ],
    [
        'checkoutMethodId',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('data'), '$.value.checkoutMethod.id'),
            type: SQLValueType.JSONString,
            nullable: true,
        }),
    ],
    [
        'checkoutMethod',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('data'), '$.value.checkoutMethod.type'),
            type: SQLValueType.JSONString,
            nullable: true,
        }),
    ],
    [
        'timeSlotDate',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('data'), '$.value.timeSlot.date'),
            type: SQLValueType.JSONString,
            nullable: true,
        }),
    ],
    [
        'validAt',
        createColumnFilter({
            expression: SQL.column('validAt'),
            type: SQLValueType.Datetime,
            nullable: true,
        }),
    ],
    [
        'name',
        createColumnFilter({
            expression: new SQLCast(
                new SQLConcat(
                    new SQLJsonUnquote(
                        SQL.jsonExtract(SQL.column('data'), '$.value.customer.firstName'),
                    ),
                    new SQLScalar(' '),
                    new SQLJsonUnquote(
                        SQL.jsonExtract(SQL.column('data'), '$.value.customer.lastName'),
                    ),
                ),
                'CHAR',
            ),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'email',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('data'), '$.value.customer.email'),
            type: SQLValueType.JSONString,
            nullable: false,
        }),
    ],
    [
        'phone',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('data'), '$.value.customer.phone'),
            type: SQLValueType.JSONString,
            nullable: false,
        }),
    ],
    [
        'totalPrice',
        createColumnFilter({
            expression: SQL.column('totalPrice'),
            type: SQLValueType.Number,
            nullable: false,
        }),
    ],
    [
        'amount',
        createColumnFilter({
            expression: SQL.column('amount'),
            type: SQLValueType.Number,
            nullable: false,
        }),
    ],
    [
        'timeSlotTime',
        createColumnFilter({
            expression: SQL.column('timeSlotTime'),
            type: SQLValueType.Datetime,
            nullable: true,
        }),
    ],
    [
        'discountCodes',
        new Map([
            ...baseSQLFilterCompilers,
            [
                'code',
                createColumnFilter({
                    expression: SQL.jsonExtract(
                        SQL.column('data'),
                        '$.value.discountCodes[*].code',
                    ),
                    type: SQLValueType.JSONArray,
                    nullable: true,
                }),
            ],
        ]),
    ],
    [
        'items',
        createExistsFilter(
            /**
             * There is a bug in MySQL 8 that is fixed in 9.3
             * where EXISTS (select * from json_table(...)) does not work
             * To fix this, we do a double select with join inside the select
             * It is a bit slower, but it works for now.
             */
            SQL.select()
                .from('webshop_orders', 'innerOrders')
                .join(
                    SQL.join(
                        SQL.jsonTable(
                            SQL.jsonExtract(
                                SQL.column('innerOrders', 'data'),
                                '$.value.cart.items',
                            ),
                            'items',
                        )
                            .addColumn('amount', 'INT', '$.amount')
                            .addColumn('productId', 'TEXT', '$.product.id')
                            .addColumn('productPriceId', 'TEXT', '$.productPrice.id')
                            .addColumn('options', 'JSON', '$.options')
                            .addColumn('fieldAnswers', 'JSON', '$.fieldAnswers'),
                    ),
                )
                .where(SQL.column('innerOrders', 'id'), SQL.column('webshop_orders', 'id'))
                // Keep the parent JSON_TABLE correlated when its columns feed nested JSON_TABLE queries.
                .having(SQL.where(new SQLCount(), '>', new SQLScalar(0))),
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'amount',
                    createColumnFilter({
                        expression: SQL.column('items', 'amount'),
                        type: SQLValueType.Number,
                        nullable: false,
                    }),
                ],
                [
                    'product',
                    new Map([
                        ...baseSQLFilterCompilers,
                        [
                            'id',
                            createColumnFilter({
                                expression: SQL.column('items', 'productId'),
                                type: SQLValueType.String,
                                nullable: false,
                            }),
                        ],
                    ]),
                ],
                [
                    'productPrice',
                    new Map([
                        ...baseSQLFilterCompilers,
                        [
                            'id',
                            createColumnFilter({
                                expression: SQL.column('items', 'productPriceId'),
                                type: SQLValueType.String,
                                nullable: false,
                            }),
                        ],
                    ]),
                ],
                [
                    'options',
                    createExistsFilter(
                        SQL.select()
                            .from(
                                SQL.jsonTable(SQL.column('items', 'options'), 'options')
                                    .addColumn('optionId', 'TEXT', '$.option.id')
                                    .addColumn('optionMenuId', 'TEXT', '$.optionMenu.id'),
                            )
                            // Aggregation prevents MySQL 8 from reordering JSON_TABLE before its parent item (bug #114897).
                            .having(SQL.where(new SQLCount(), '>', new SQLScalar(0))),
                        new Map([
                            ...baseSQLFilterCompilers,
                            [
                                'option',
                                new Map([
                                    ...baseSQLFilterCompilers,
                                    [
                                        'id',
                                        createColumnFilter({
                                            expression: SQL.column('options', 'optionId'),
                                            type: SQLValueType.String,
                                            nullable: false,
                                        }),
                                    ],
                                ]),
                            ],
                            [
                                'optionMenu',
                                new Map([
                                    ...baseSQLFilterCompilers,
                                    [
                                        'id',
                                        createColumnFilter({
                                            expression: SQL.column('options', 'optionMenuId'),
                                            type: SQLValueType.String,
                                            nullable: false,
                                        }),
                                    ],
                                ]),
                            ],
                        ]),
                    ),
                ],
                [
                    'fieldAnswers',
                    createExistsFilter(
                        SQL.select()
                            .from(
                                SQL.jsonTable(SQL.column('items', 'fieldAnswers'), 'fieldAnswers')
                                    .addColumn('fieldId', 'TEXT', '$.field.id')
                                    .addColumn('answer', 'TEXT', '$.answer'),
                            )
                            // Aggregation prevents MySQL 8 from reordering JSON_TABLE before its parent item (bug #114897).
                            .having(SQL.where(new SQLCount(), '>', new SQLScalar(0))),
                        new Map([
                            ...baseSQLFilterCompilers,
                            [
                                'field',
                                new Map([
                                    ...baseSQLFilterCompilers,
                                    [
                                        'id',
                                        createColumnFilter({
                                            expression: SQL.column('fieldAnswers', 'fieldId'),
                                            type: SQLValueType.String,
                                            nullable: false,
                                        }),
                                    ],
                                ]),
                            ],
                            [
                                'answer',
                                createColumnFilter({
                                    expression: SQL.column('fieldAnswers', 'answer'),
                                    type: SQLValueType.String,
                                    nullable: false,
                                }),
                            ],
                        ]),
                    ),
                ],
            ]),
        ),
    ],

    [
        'recordAnswers',
        createWildcardColumnFilter(
            (key: string) => ({
                expression: SQL.jsonExtract(
                    SQL.column('data'),
                    `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}`,
                    true,
                ),
                type: SQLValueType.JSONObject,
                nullable: true,
            }),
            (key: string) =>
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'selected',
                        createColumnFilter({
                            expression: SQL.jsonExtract(
                                SQL.column('data'),
                                `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}.selected`,
                                true,
                            ),
                            type: SQLValueType.JSONBoolean,
                            nullable: true,
                        }),
                    ],
                    [
                        'selectedChoice',
                        new Map([
                            ...baseSQLFilterCompilers,
                            [
                                'id',
                                createColumnFilter({
                                    expression: SQL.jsonExtract(
                                        SQL.column('data'),
                                        `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}.selectedChoice.id`,
                                        true,
                                    ),
                                    type: SQLValueType.JSONString,
                                    nullable: true,
                                }),
                            ],
                        ]),
                    ],
                    [
                        'selectedChoices',
                        new Map([
                            ...baseSQLFilterCompilers,
                            [
                                'id',
                                createColumnFilter({
                                    expression: SQL.jsonExtract(
                                        SQL.column('data'),
                                        `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}.selectedChoices[*].id`,
                                        true,
                                    ),
                                    type: SQLValueType.JSONArray,
                                    nullable: true,
                                }),
                            ],
                        ]),
                    ],
                    [
                        'value',
                        createColumnFilter({
                            expression: SQL.jsonExtract(
                                SQL.column('data'),
                                `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}.value`,
                                true,
                            ),
                            type: SQLValueType.JSONScalar, // Can be string, number or boolean
                            nullable: true,
                        }),
                    ],
                    [
                        'dateValue',
                        createColumnFilter({
                            expression: SQL.jsonExtract(
                                SQL.column('data'),
                                `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}.dateValue`,
                                true,
                            ),
                            type: SQLValueType.JSONDate,
                            nullable: true,
                        }),
                    ],
                ]),
        ),
    ],
    [
        'payments',
        createExistsFilter(
            // should equal payments on structure
            SQL.select()
                .from(SQL.table('balance_items'))
                .join(
                    SQL.join(SQL.table('balance_item_payments')).where(
                        SQL.column('balance_items', 'id'),
                        SQL.column('balance_item_payments', 'balanceItemId'),
                    ),
                )
                .join(
                    SQL.join(SQL.table('payments')).where(
                        SQL.column('payments', 'id'),
                        SQL.column('balance_item_payments', 'paymentId'),
                    ),
                )
                .where(SQL.column('balance_items', 'orderId'), SQL.column('webshop_orders', 'id'))
                // payments on structure filter away failed payments -> also filter out failed payments in backend
                .whereNot(SQL.column('payments', 'status'), PaymentStatus.Failed),
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'paidAt',
                    createColumnFilter({
                        expression: SQL.column(Payment.table, 'paidAt'),
                        type: SQLValueType.Datetime,
                        nullable: false,
                    }),
                ],
                ['method', paymentFilterCompilers.get('method')!],
                ['status', paymentFilterCompilers.get('status')!],
                ['price', paymentFilterCompilers.get('price')!],
                ['transferDescription', paymentFilterCompilers.get('transferDescription')!],
            ]),
        ),
    ],
    // not same as open balance (balance can be negative)
    [
        'amountToPay',
        createColumnFilter({
            expression: SQL.calculation(SQL.column('totalPrice')).subtract(getPricePaidSubQuery()),
            type: SQLValueType.Number,
            nullable: false,
        }),
    ],
    // Same as Order.openBalance: nothing has to be paid for a canceled order, so what was paid goes back to the customer
    [
        'openBalance',
        createColumnFilter({
            expression: SQL.calculation(
                SQL.if(SQL.column('webshop_orders', 'status'), [
                    OrderStatus.Canceled,
                    OrderStatus.Deleted,
                ])
                    .then(0)
                    .else(SQL.column('totalPrice')),
            ).subtract(SQL.coalesce(getPricePaidSubQuery(), new SQLScalar(0))),
            type: SQLValueType.Number,
            nullable: false,
        }),
    ],
    // Same as PrivateOrderWithTickets.ticketScanStatus: 'none' for an order without tickets
    [
        'ticketScanStatus',
        createColumnFilter({
            expression: getTicketsSubQuery(
                new SQLIf(new SQLCount(SQL.column(Ticket.table, 'scannedAt')), 0)
                    .then(new SQLScalar('none'))
                    .else(
                        new SQLIf(
                            new SQLCount(SQL.column(Ticket.table, 'scannedAt')),
                            new SQLCount(),
                        )
                            .then(new SQLScalar('all'))
                            .else(new SQLScalar('partial')),
                    ),
            ),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'ticketScannedAt',
        createColumnFilter({
            expression: getTicketsSubQuery(new SQLMin(SQL.column(Ticket.table, 'scannedAt'))),
            type: SQLValueType.Datetime,
            nullable: true,
        }),
    ],
    [
        'ticketCount',
        createColumnFilter({
            expression: getTicketsSubQuery(new SQLCount()),
            type: SQLValueType.Number,
            nullable: false,
        }),
    ],
]);

function getTicketsSubQuery(expression: SQLExpression): SQLExpression {
    return SQL.subQuery(
        SQL.select(expression)
            .from(SQL.table(Ticket.table))
            .where(SQL.column(Ticket.table, 'orderId'), SQL.column('webshop_orders', 'id'))
            .where(SQL.column(Ticket.table, 'deletedAt'), null),
    );
}

function getPricePaidSubQuery(): SQLExpression {
    return SQL.subQuery(
        SQL.select(new SQLSum(SQL.column('balance_items', 'pricePaid')))
            .from(SQL.table('balance_items'))
            .where(SQL.column('balance_items', 'orderId'), SQL.column('webshop_orders', 'id')),
    );
}
