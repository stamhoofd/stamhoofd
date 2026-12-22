/** Keeps generated queries from filling the trace collector's memory. */
const maxTextLength = 10_000;

/** Quoted identifiers, comments and string literals, including a literal that is never closed. */
const quotedOrComment =
    /`[^`]*`|\/\*[\s\S]*?(?:\*\/|$)|#[^\n]*|--(?=\s|$)[^\n]*|'[^'\\]*(?:(?:\\[\s\S]|'')[^'\\]*)*(?:'|\\?$)|"[^"\\]*(?:(?:\\[\s\S]|"")[^"\\]*)*(?:"|\\?$)/g;

/** Paths such as "$.name" and '$[*]' are part of the query, but "$2b$10$..." can be a password hash. */
const jsonPath = /^(['"])\$(?:[.[][\w.[\]*-]*)?\1$/;

/** Hints such as MAX_EXECUTION_TIME(5000) change how a query runs, unlike other comments. */
const optimizerHint = /^\/\*\+[^'"]*\*\/$/;

const identifier = '(?:`[^`]+`|[\\w$]+)';
/** A best guess for queries without structured table names: EXTRACT(YEAR FROM x) also matches. */
const firstTable = new RegExp(
    `\\b(?:FROM|INTO|UPDATE|TABLE)\\s+(?:(?:IGNORE|LOW_PRIORITY|TABLE)\\s+|IF\\s+(?:NOT\\s+)?EXISTS\\s+)?(${identifier}(?:\\.${identifier})?)`,
    'i',
);

/**
 * Describes a query for tracing. `text` keeps the placeholders, and replaces every string literal
 * with one, because raw queries can contain values. Numbers stay readable, for example in LIMIT.
 * Long placeholder lists are shortened.
 */
export function describeQuery(sql: string): { text: string; verb?: string; table?: string } {
    const text = sql
        .replace(quotedOrComment, (match) => {
            if (match.startsWith('`') || jsonPath.test(match) || optimizerHint.test(match)) {
                return match;
            }
            return match.startsWith("'") || match.startsWith('"') ? '?' : ' ';
        })
        .replace(/\?(?:\s*,\s*\?){4,}/g, '?, ...')
        .trim();

    return {
        text: text.length > maxTextLength ? text.slice(0, maxTextLength) + '...' : text,
        verb: /^\w+/.exec(text)?.[0].toUpperCase(),
        table: firstTable.exec(text)?.[1].replaceAll('`', ''),
    };
}
