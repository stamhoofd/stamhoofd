/**
 * Completion state shared by HTTP metrics and tracing.
 *
 * @packageDocumentation
 */

import { errorMonitor } from 'node:events';
import type { ServerResponse } from 'node:http';

type Completion = { status: number; headersSent: boolean; aborted: boolean };
type Observer = (completion: Completion) => void;
const observers = new WeakMap<ServerResponse, Observer[]>();

/**
 * Registers an observer before a Node response completes. All observers receive
 * the same outcome from the first finish, close, or error event.
 */
export function observeResponseEnd(response: ServerResponse, observer: Observer): void {
    const existing = observers.get(response);
    if (existing) {
        existing.push(observer);
        return;
    }
    const callbacks = [observer];
    observers.set(response, callbacks);

    /** Detaches the listeners before notifying observers so completion is reported once. */
    const finish = () => {
        response.off('finish', finish);
        response.off('close', finish);
        response.off(errorMonitor, finish);
        observers.delete(response);
        const completion = {
            status: response.statusCode,
            headersSent: response.headersSent,
            aborted: !response.writableFinished,
        };
        for (const callback of callbacks) callback(completion);
    };
    response.once('finish', finish);
    response.once('close', finish);
    response.once(errorMonitor, finish);
}
