const maxQueryLength = 1000;

/** A MySQL or network error code, such as ER_LOCK_DEADLOCK. Unlike the message, it never contains values. */
export function databaseErrorCode(error: unknown): string | undefined {
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
        return /^[A-Z][A-Z0-9_]{1,63}$/.test(error.code) ? error.code : undefined;
    }
}

function failureReason(cause: unknown): string {
    const code = databaseErrorCode(cause);
    if (code) return code;
    // The driver's own messages explain what went wrong, such as a closed connection
    if (
        cause instanceof Error &&
        !('sqlMessage' in cause || 'sql' in cause || 'sqlState' in cause)
    ) {
        return cause.message;
    }
    return 'Database operation failed';
}

/**
 * A failed query. The message is safe to report: MySQL's own message can contain values, so it
 * stays in `cause`.
 */
export class DatabaseError extends Error {
    readonly code?: string;

    /** @param query The query without its values, see {@link describeQuery}. */
    constructor(query: string, cause: unknown) {
        const text = query.length > maxQueryLength ? query.slice(0, maxQueryLength) + '...' : query;
        super(`${failureReason(cause)}: ${text}`, { cause });
        this.code = databaseErrorCode(cause);
    }
}
