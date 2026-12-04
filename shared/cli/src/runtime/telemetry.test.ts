import { afterEach, expect, it, vi } from 'vitest';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { TerminalRenderer } from '@stamhoofd/node-opentelemetry-terminal';
import { withLogSink } from '@stamhoofd/common-opentelemetry-decorators';
import { RunVerbosity } from './command-runner.js';
import { getCliTelemetry, withCliCleanup, withCliPrompt, withCliTelemetry } from './telemetry.js';

const mocks = vi.hoisted(() => ({
    start: vi.fn(),
    shutdown: vi.fn(async () => {}),
    terminalShutdown: vi.fn(async () => {}),
    log: vi.fn(),
}));
vi.mock('@opentelemetry/sdk-node', () => ({
    NodeSDK: vi.fn(
        class {
            start = mocks.start;
            shutdown = mocks.shutdown;
        },
    ),
}));
vi.mock('@stamhoofd/node-opentelemetry-terminal', () => ({
    TerminalRenderer: vi.fn(
        class {
            log = mocks.log;
            shutdown = mocks.terminalShutdown;
        },
    ),
}));
vi.mock('@stamhoofd/common-opentelemetry-decorators', () => ({
    instrument: (_name: string, callback: (...args: unknown[]) => unknown) => callback,
    withSpan: (_name: string, callback: () => unknown) => callback(),
    withLogSink: vi.fn((_sink: unknown, callback: () => unknown) => callback()),
}));
afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

it.each([
    [RunVerbosity.Quiet, 'quiet'],
    [RunVerbosity.Command, 'normal'],
    [RunVerbosity.Output, 'verbose'],
] as const)('maps CLI verbosity %s to the terminal renderer', async (verbosity, expected) => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', '');
    vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', '');
    await expect(withCliTelemetry('test', verbosity, async () => 42)).resolves.toBe(42);
    expect(TerminalRenderer).toHaveBeenCalledWith(
        expect.objectContaining({
            verbosity: expected,
            groupBy: ['environment', 'vault'],
            terminal: expect.anything(),
        }),
    );
    expect(NodeSDK).toHaveBeenCalledWith(
        expect.objectContaining({ serviceName: 'stam', spanProcessors: [expect.anything()] }),
    );
    expect(withLogSink).toHaveBeenCalledWith(mocks.log, expect.any(Function));
    expect(mocks.start).toHaveBeenCalledOnce();
    expect(mocks.shutdown).toHaveBeenCalledOnce();
});

it('shuts down telemetry when the command fails', async () => {
    const error = new Error('Command failed');
    await expect(
        withCliTelemetry('test', RunVerbosity.Command, async () => {
            throw error;
        }),
    ).rejects.toBe(error);
    expect(mocks.shutdown).toHaveBeenCalledOnce();
});

it('allows the development command to keep its own spans local with OTLP configured', async () => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'http://127.0.0.1:4318');
    await withCliTelemetry('stam.dev', RunVerbosity.Command, async () => {}, false);
    expect(NodeSDK).toHaveBeenCalledWith(
        expect.objectContaining({ spanProcessors: [expect.anything()] }),
    );
});

it('reuses the SDK, terminal and cancellation scope in nested commands', async () => {
    await withCliTelemetry('parent', RunVerbosity.Command, async () => {
        const parent = getCliTelemetry();
        await withCliTelemetry('child', RunVerbosity.Output, async () => {
            expect(getCliTelemetry()).toBe(parent);
        });
        expect(mocks.shutdown).not.toHaveBeenCalled();
    });
    expect(mocks.start).toHaveBeenCalledOnce();
    expect(mocks.shutdown).toHaveBeenCalledOnce();
});

it('preserves the command error when shutdown fails', async () => {
    mocks.shutdown.mockRejectedValueOnce(new Error('export failed'));
    const error = new Error('command failed');
    await expect(
        withCliTelemetry('test', RunVerbosity.Quiet, async () => {
            throw error;
        }),
    ).rejects.toBe(error);
});

it('bounds shutdown and still returns a successful command result', async () => {
    vi.useFakeTimers();
    mocks.shutdown.mockImplementationOnce(() => new Promise(() => {}));
    const result = withCliTelemetry('test', RunVerbosity.Quiet, async () => 42);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toBe(42);
});

it('executes the command once when SDK startup fails', async () => {
    mocks.start.mockImplementationOnce(() => {
        throw new Error('SDK unavailable');
    });
    const callback = vi.fn(async () => 42);
    await expect(withCliTelemetry('test', RunVerbosity.Quiet, callback)).resolves.toBe(42);
    expect(callback).toHaveBeenCalledOnce();
});

it('shares terminal ownership with prompts and scopes signal listeners to the invocation', async () => {
    const listeners = process.listenerCount('SIGINT');
    expect(getCliTelemetry()).toBeUndefined();
    await withCliTelemetry('test', RunVerbosity.Quiet, async () => {
        const runtime = getCliTelemetry()!;
        await withCliPrompt(async () => {
            expect(runtime.terminal.isSuspended).toBe(true);
        });
        expect(runtime.terminal.isSuspended).toBe(false);
        process.emit('SIGINT');
        expect(runtime.signal.aborted).toBe(true);
    });
    expect(getCliTelemetry()).toBeUndefined();
    expect(process.listenerCount('SIGINT')).toBe(listeners);
});

it('allows cleanup after cancellation without reviving the cancelled operation', async () => {
    await withCliTelemetry('test', RunVerbosity.Quiet, async () => {
        const original = getCliTelemetry()!;
        process.emit('SIGINT');
        await withCliCleanup(async () => {
            expect(getCliTelemetry()?.terminal).toBe(original.terminal);
            expect(getCliTelemetry()?.signal.aborted).toBe(false);
            process.emit('SIGINT');
            expect(getCliTelemetry()?.signal.aborted).toBe(true);
        });
        expect(getCliTelemetry()).toBe(original);
        expect(original.signal.aborted).toBe(true);
    });
});
