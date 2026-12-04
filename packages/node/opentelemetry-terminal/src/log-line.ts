import { styleText } from 'node:util';

/** Writes a standalone application log line without intercepting console or modifying its telemetry record. */
export function writeLogLine(
    level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR',
    message: string,
    attributes?: Record<string, unknown>,
): void {
    const stream = level === 'ERROR' ? process.stderr : process.stdout;
    const color = { DEBUG: 'dim', INFO: 'cyan', WARN: 'yellow', ERROR: 'red' } as const;
    const label = styleText(color[level], level, { stream });
    const details =
        attributes &&
        Object.entries(attributes)
            .map(
                ([key, value]) =>
                    `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`,
            )
            .join(' ');
    stream.write(`${label} ${message}${details ? ' ' + details : ''}\n`);
}
