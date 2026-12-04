import type { ServerResponse } from 'node:http';

/** Observe the actual response outcome once. A close before finish is an abort. */
export function onHttpResponseEnd(
    response: ServerResponse,
    observe: (outcome: { status?: number; aborted: boolean }) => void,
): void {
    /** Unsubscribes from both events so a close following finish cannot report the response twice. */
    const complete = () => {
        response.off('finish', complete);
        response.off('close', complete);
        observe({
            status: response.headersSent ? response.statusCode : undefined,
            aborted: !response.writableFinished,
        });
    };
    response.once('finish', complete);
    response.once('close', complete);
}
