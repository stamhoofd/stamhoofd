import { SeverityNumber } from '@opentelemetry/api';
import { LoggerProvider } from '@opentelemetry/sdk-logs';
import { expect, it, vi } from 'vitest';
import { bufferedTerminalLogs } from './application-logs.js';

it('replays only the failing operation, once, including diagnostics before a rejection', async () => {
    const buffer = bufferedTerminalLogs();
    const provider = new LoggerProvider({ processors: [buffer] });
    const logger = provider.getLogger('setup');
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
        logger.emit({ body: 'successful worker' });
        buffer.clear();
        logger.emit({ body: 'starting next worker' });
        expect(write).not.toHaveBeenCalled();
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'migration failed',
            attributes: {
                'exception.message': 'first line\nsecond line',
                'url.path': '/\u001b[2J',
            },
        });
        expect(write).toHaveBeenCalledExactlyOnceWith(
            expect.stringMatching(/starting next worker.*\n.*migration failed/),
        );
        logger.emit({ body: 'cleanup' });
        buffer.replay();
        const output = write.mock.calls.map(([text]) => text).join('');
        expect(output).toContain('exception.message="first line\\nsecond line"');
        expect(output).not.toContain('\u001b[2J');
        expect(output).not.toContain('successful worker');
        expect(output.match(/migration failed/g)).toHaveLength(1);
        expect(output).toContain('cleanup');
    } finally {
        write.mockRestore();
        await provider.shutdown();
    }
});
