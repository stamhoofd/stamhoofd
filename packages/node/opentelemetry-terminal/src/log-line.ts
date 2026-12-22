import { styleText } from 'node:util';

/** Formats the line for its destination stream without writing to it. */
export function formatLogLine(
    level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL',
    message: string,
    attributes?: Record<string, unknown>,
) {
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
                    // Escape line breaks and other control characters, so a value stays on the same line.
                    `${key}=${typeof value === 'string' && !/\p{Cc}/u.test(value) ? value : JSON.stringify(value)}`,
            )
            .join(' ');
    return `${label} ${message}${details ? ' ' + details : ''}\n`;
}
