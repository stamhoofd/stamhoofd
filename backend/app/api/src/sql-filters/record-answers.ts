import type { SQLExpression, SQLFilterCompiler } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createWildcardColumnFilter,
    SQL,
    SQLJsonExtract,
    SQLValueType,
} from '@stamhoofd/node-sql';

/**
 * Filters on the answers in a JSON column that holds a map of record answers by record id, such as
 * `{ recordAnswers: { [recordId]: { selected: true } } }`.
 *
 * @param column The JSON column with the answers.
 * @param path The JSON path of the map in that column, such as `$.value`.
 * @param checkPermission Throws when the admin may not filter on the answers to this record.
 */
export function createRecordAnswersFilter({
    column,
    path,
    checkPermission,
}: {
    column: SQLExpression;
    path: string;
    checkPermission: (recordId: string) => Promise<void>;
}): SQLFilterCompiler {
    const extract = (key: string, subPath: string) =>
        SQL.jsonExtract(
            column,
            `${path}.${SQLJsonExtract.escapePathComponent(key)}${subPath}`,
            true,
        );

    return createWildcardColumnFilter(
        (key: string) => ({
            expression: extract(key, ''),
            type: SQLValueType.JSONObject,
            nullable: true,
        }),
        (key: string) =>
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'selected',
                    createColumnFilter({
                        expression: extract(key, '.selected'),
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
                                expression: extract(key, '.selectedChoice.id'),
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
                                expression: extract(key, '.selectedChoices[*].id'),
                                type: SQLValueType.JSONArray,
                                nullable: true,
                            }),
                        ],
                    ]),
                ],
                [
                    'value',
                    createColumnFilter({
                        expression: extract(key, '.value'),
                        type: SQLValueType.JSONScalar, // Can be string, number or boolean
                        nullable: true,
                    }),
                ],
                [
                    'dateValue',
                    createColumnFilter({
                        expression: extract(key, '.dateValue'),
                        type: SQLValueType.JSONDate,
                        nullable: true,
                    }),
                ],
            ]),
        { checkPermission },
    );
}
