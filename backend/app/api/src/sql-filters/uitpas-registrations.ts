import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    SQL,
    SQLCast,
    SQLConcat,
    SQLIf,
    SQLJsonUnquote,
    SQLScalar,
    SQLValueType,
} from '@stamhoofd/node-sql';
import { UitpasRegistrationStatus } from '@stamhoofd/structures/webshops/UitpasRegistration.js';

const table = 'webshop_uitpas_numbers';
const orderData = SQL.column('webshop_orders', 'data');

/**
 * The query should also join the orders
 *
 * @param linkedProductIds The products that have a UiTPAS event now
 */
export const getUitpasRegistrationFilterCompilers = (
    linkedProductIds: string[],
): SQLFilterDefinitions =>
    new Map([
        ...baseSQLFilterCompilers,
        [
            'id',
            createColumnFilter({
                expression: SQL.column(table, 'id'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'orderId',
            createColumnFilter({
                expression: SQL.column(table, 'orderId'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'uitpasNumber',
            createColumnFilter({
                expression: SQL.column(table, 'uitpasNumber'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'label',
            createColumnFilter({
                expression: SQL.column(table, 'basePriceLabel'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'status',
            createColumnFilter({
                // Same as GetUitpasRegistrationsEndpoint.getStatus
                expression: new SQLIf(SQL.whereNot(SQL.column(table, 'cancellationFailedAt'), null))
                    .then(new SQLScalar(UitpasRegistrationStatus.CancellationFailed))
                    .else(
                        new SQLIf(SQL.whereNot(SQL.column(table, 'ticketSaleId'), null))
                            .then(new SQLScalar(UitpasRegistrationStatus.Registered))
                            .else(
                                new SQLIf(SQL.whereNot(SQL.column(table, 'uitpasEventUrl'), null))
                                    .then(
                                        new SQLScalar(UitpasRegistrationStatus.RegistrationFailed),
                                    )
                                    .else(
                                        linkedProductIds.length === 0
                                            ? new SQLScalar(UitpasRegistrationStatus.NotLinked)
                                            : new SQLIf(
                                                  SQL.where(
                                                      SQL.column(table, 'productId'),
                                                      linkedProductIds,
                                                  ),
                                              )
                                                  .then(
                                                      new SQLScalar(
                                                          UitpasRegistrationStatus.NotRegistered,
                                                      ),
                                                  )
                                                  .else(
                                                      new SQLScalar(
                                                          UitpasRegistrationStatus.NotLinked,
                                                      ),
                                                  ),
                                    ),
                            ),
                    ),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'customerName',
            createColumnFilter({
                expression: new SQLCast(
                    new SQLConcat(
                        new SQLJsonUnquote(
                            SQL.jsonExtract(orderData, '$.value.customer.firstName'),
                        ),
                        new SQLScalar(' '),
                        new SQLJsonUnquote(SQL.jsonExtract(orderData, '$.value.customer.lastName')),
                    ),
                    'CHAR',
                ),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'orderedAt',
            createColumnFilter({
                expression: SQL.column('webshop_orders', 'createdAt'),
                type: SQLValueType.Datetime,
                nullable: false,
            }),
        ],
    ]);
