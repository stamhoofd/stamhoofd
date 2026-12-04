import type { SQLExpression, SQLNamedExpression } from './SQLExpression.js';

export enum SQLJoinType {
    Left = 'Left',
    Right = 'Right',
    Inner = 'Inner',
    Outer = 'Outer',
}

export interface SQLJoinExpression extends SQLExpression {
    type: SQLJoinType;
    table: SQLNamedExpression;
}

// Nominal identity for SELECT-specific handling without importing the query builder.
export class SQLSelectBase {
    /** Physical table names available to tracing; an opaque SELECT source contributes none. */
    get tableNames(): readonly string[] {
        return [];
    }

    get isAlways(): boolean | null {
        return null;
    }
}
