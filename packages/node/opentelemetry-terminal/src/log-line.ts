/**
 * Applies stdout styling and appends attributes after the SDK adapter has
 * chosen a severity and assembled the message.
 *
 * @module
 */

import { styleText } from 'node:util';

/** Formats the line for its destination stream without writing to it. */
export function formatLogLine(
    level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL',
    message: string,
    attributes?: Record<string, unknown>,
): string {
    const color = {
        DEBUG: 'dim',
        INFO: 'cyan',
        WARN: 'yellow',
        ERROR: 'red',
        FATAL: 'red',
    } as const;
    const label = styleText(color[level], level, { stream: process.stdout });
    const details =
        attributes &&
        Object.entries(attributes)
            .map(
                ([key, value]) =>
                    `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`,
            )
            .join(' ');
    return `${label} ${message}${details ? ' ' + details : ''}\n`;
}
