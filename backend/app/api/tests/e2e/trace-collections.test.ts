import { context, propagation, trace } from '@opentelemetry/api';
import { Invoice, Member } from '@stamhoofd/models';
import { initializeTelemetry } from '@stamhoofd/node-application';
import { Database } from '@stamhoofd/node-database';
import {
    compileToSQLFilter,
    createColumnFilter,
    createJoinedRelationFilter,
    SQL,
    SQLValueType,
} from '@stamhoofd/node-sql';
import { expect, it } from 'vitest';

it('records table names and the query text without values on query spans', async () => {
    const spans: { name: string; traceId: string; tables: unknown; text: unknown }[] = [];
    const runtime = initializeTelemetry('sql-collections-test', {
        traces: () => ({
            /** Captures completed spans only. */
            onStart() {},
            onEnd(span) {
                spans.push({
                    name: span.name,
                    traceId: span.spanContext().traceId,
                    tables: span.attributes['stamhoofd.db.tables'],
                    text: span.attributes['db.query.text'],
                });
            },
            /** Nothing is buffered: completed spans are recorded synchronously. */
            async forceFlush() {},
            /** The in-memory recorder holds no transport resources. */
            async shutdown() {},
        }),
    });
    const tracer = trace.getTracer('sql-collections-test');
    try {
        await Promise.all(
            [Invoice, Member].map((model) =>
                tracer.startActiveSpan('caller', async (caller) => {
                    try {
                        await model.select().limit(1).count();
                        await SQL.select().from('invoices', 'canary_alias').count();
                        await SQL.select()
                            .from('invoices', 'canary_left')
                            .join(
                                SQL.leftJoin(
                                    SQL.select()
                                        .from('users', 'canary_inner')
                                        .as('canary_subquery'),
                                ).where('id', 'canary_bind'),
                            )
                            .join(
                                SQL.leftJoin('users', 'canary_duplicate').where(
                                    'id',
                                    'canary_bind',
                                ),
                            )
                            .count();

                        const source =
                            model === Invoice
                                ? SQL.table('organizations', 'canary_filter')
                                : SQL.jsonTable(
                                      SQL.scalar('["canary_bind"]'),
                                      'canary_filter',
                                  ).addColumn('id', 'VARCHAR', '$');
                        const relation = SQL.leftJoin(source).where(
                            SQL.column('id'),
                            SQL.parentColumn('organizationId'),
                        );
                        const filter = await compileToSQLFilter(
                            { relation: { id: 'canary_bind' } },
                            new Map([
                                [
                                    'relation',
                                    createJoinedRelationFilter(
                                        relation,
                                        new Map([
                                            [
                                                'id',
                                                createColumnFilter({
                                                    expression: SQL.column('id'),
                                                    type: SQLValueType.String,
                                                    nullable: false,
                                                }),
                                            ],
                                        ]),
                                    ),
                                ],
                            ]),
                        );
                        await Invoice.select()
                            .join(
                                SQL.leftJoin('users', 'canary_explicit').where('id', 'canary_bind'),
                            )
                            .where(filter)
                            .count();
                        await Database.select('SELECT ? AS canary_column FROM invoices', [
                            'canary_bind',
                        ]);
                        await SQL.select().from('information_schema.TABLES').count();
                        await expect(
                            SQL.select().from('missing_trace_test_table').count(),
                        ).rejects.toMatchObject({
                            code: 'ER_NO_SUCH_TABLE',
                        });

                        const own = spans.filter(
                            (span) => span.traceId === caller.spanContext().traceId,
                        );
                        expect(own.map((span) => span.name)).toEqual([
                            `SELECT ${model.table}`,
                            'SELECT invoices',
                            'SELECT invoices',
                            'SELECT invoices',
                            'SELECT invoices',
                            'SELECT information_schema.TABLES',
                            'SELECT missing_trace_test_table',
                        ]);
                        expect(own.map((span) => span.tables)).toEqual([
                            [model.table],
                            ['invoices'],
                            ['invoices', 'users'],
                            model === Invoice
                                ? ['invoices', 'users', 'organizations']
                                : ['invoices', 'users'],
                            undefined,
                            ['information_schema.TABLES'],
                            ['missing_trace_test_table'],
                        ]);
                        expect(own[4].text).toBe('SELECT ? AS canary_column FROM invoices');
                        expect(JSON.stringify(own)).not.toContain('canary_bind');
                    } finally {
                        caller.end();
                    }
                }),
            ),
        );
    } finally {
        await runtime.shutdown();
        trace.disable();
        context.disable();
        propagation.disable();
    }
});
