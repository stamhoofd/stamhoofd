import net from 'node:net';
import { randomUUID } from 'node:crypto';
import type { DevSpan } from './spans.js';

/** Application owners understood by the development footer. */
export type DevApp = 'shared' | 'dashboard' | 'api' | 'docs' | 'webshop' | 'renderer' | 'stats' | 'reservations';
export type DevEventName = 'build.started' | 'build.succeeded' | 'build.failed' | 'starting' | 'ready' | 'stopped';
/**
 * Versioned NDJSON message shared by development producers and the CLI receiver.
 * @remarks `generation` and `time` are decimal monotonic nanoseconds, not wall-clock
 * timestamps. Sequence numbers are emitter-local; supervisor and child share a
 * process identity but have separate sequences. Build events require a cycleId;
 * other events must omit it. `startupOwner` delegates startup reporting to the application.
 */
export type DevEvent = {
    version: 1;
    app: DevApp;
    event: DevEventName;
    session: string;
    processId: string;
    generation: string;
    time: string;
    sequence: number;
    cycleId?: string;
    errors?: number;
    failed?: boolean;
    traceparent?: string;
    startupOwner?: 'application';
};

/** Maximum UTF-8 frame size, including the trailing newline. */
export const maxEventBytes = 16 * 1024;
const apps = ['shared', 'dashboard', 'api', 'docs', 'webshop', 'renderer', 'stats', 'reservations'];
const events = ['build.started', 'build.succeeded', 'build.failed', 'starting', 'ready', 'stopped'];

/**
 * Validates decoded wire fields before handing events to status/telemetry consumers.
 * @param value - Parsed JSON; frame-size and session checks belong to the receiver.
 * @returns Whether the value satisfies version 1 of the development protocol.
 */
export function isDevEvent(value: unknown): value is DevEvent {
    if (value === null || typeof value !== 'object') return false;
    const record = value as Record<string, unknown>;
    return validateDevEvent(record);
}

function validateDevEvent(value: Record<string, unknown>): boolean {
    return value !== null && typeof value === 'object'
        && value.version === 1 && typeof value.app === 'string' && apps.includes(value.app)
        && typeof value.event === 'string' && events.includes(value.event)
        && typeof value.session === 'string' && typeof value.processId === 'string'
        && typeof value.generation === 'string' && /^\d{1,30}$/.test(value.generation)
        && typeof value.time === 'string' && /^\d{1,30}$/.test(value.time)
        && typeof value.sequence === 'number' && Number.isSafeInteger(value.sequence) && value.sequence > 0
        && (value.event.startsWith('build.') ? typeof value.cycleId === 'string' : value.cycleId === undefined)
        && (value.errors === undefined || (typeof value.errors === 'number' && Number.isSafeInteger(value.errors) && value.errors >= 0))
        && (value.failed === undefined || typeof value.failed === 'boolean')
        && (value.traceparent === undefined || typeof value.traceparent === 'string')
        && (value.startupOwner === undefined || value.startupOwner === 'application');
}

/**
 * Creates a development-only, best-effort NDJSON emitter with a lazy Unix socket.
 * @param app - Owner displayed by the CLI's development status.
 * @param env - Requires STAM_DEV_SOCKET and STAM_DEV_SESSION to deliver events.
 * STAM_DEV_PROCESS_ID and STAM_DEV_GENERATION share a supervisor's identity;
 * otherwise fresh values are generated. STAM_DEV_TRACEPARENT supplies trace context.
 * @returns An emitter whose close method must be awaited during graceful shutdown.
 * @remarks Missing configuration makes emission a no-op. Socket failure disables
 * the emitter. Oversized frames and frames exceeding the pending-byte budget
 * are dropped. Use separate emitters for spans and lifecycle events. The socket is unreferenced
 * so telemetry cannot keep an application alive. No working-directory requirement.
 */
export function createDevEmitter(app: DevApp, env: NodeJS.ProcessEnv = process.env) {
    const identity = {
        version: 1, app, session: env.STAM_DEV_SESSION,
        processId: env.STAM_DEV_PROCESS_ID ?? randomUUID(),
        generation: env.STAM_DEV_GENERATION ?? process.hrtime.bigint().toString(),
        traceparent: env.STAM_DEV_TRACEPARENT,
    };
    let sequence = 0;
    let socket: net.Socket | undefined;
    let closed = false;
    function write(frame: object) {
        if (closed || !env.STAM_DEV_SOCKET || !env.STAM_DEV_SESSION) return;
        const line = JSON.stringify(frame) + '\n';
        const size = Buffer.byteLength(line);
        if (size > maxEventBytes) return;
        if (!socket) {
            socket = net.createConnection(env.STAM_DEV_SOCKET);
            socket.unref();
            socket.on('error', () => {
                closed = true;
                socket?.destroy();
            });
            socket.on('close', () => {
                closed = true;
            });
        }
        if (socket.writableLength + size > maxEventBytes * 4) return;
        socket.write(line);
    }
    return {
        /**
         * Queues an event without waiting for delivery.
         * @param event - Lifecycle transition to report.
         * @param fields - Build events must supply cycleId; other events must omit it.
         */
        emit(event: DevEventName, fields: Pick<DevEvent, 'cycleId' | 'errors' | 'failed' | 'startupOwner'> = {}) {
            write({ ...fields, ...identity, event, time: process.hrtime.bigint().toString(), sequence: ++sequence });
        },
        /** Queues one finished span on a dedicated, best-effort trace connection. */
        span(span: DevSpan) {
            write({ version: 1, session: identity.session, span });
        },
        /** Stops further emission and drains the connection, destroying it after 250 ms. */
        async close() {
            closed = true;
            if (!socket || socket.destroyed) return;
            const connection = socket;
            await new Promise<void>((resolve) => {
                const timer = setTimeout(() => connection.destroy(), 250);
                connection.once('close', () => {
                    clearTimeout(timer);
                    resolve();
                });
                connection.end();
            });
        },
    };
}
