import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DecodedRequest } from './DecodedRequest.js';
import type { Endpoint } from './Endpoint.js';
import type { Request } from './Request.js';

export interface RequestMiddleware {
    /**
     * RouterServer calls this before parsing the request. Node has created the response
     * writer, but the endpoint has not produced a reply. Subscribe to `finish` or `close`
     * here to observe the outcome. TestServer skips this hook because it has no socket.
     */
    onHttpRequestStart?(incoming: IncomingMessage, responseWriter: ServerResponse): void;

    /**
     * Inspect or modify the parsed request before routing, or throw to reject it.
     */
    handleRequest?(request: Request): Promise<void> | void;
    /**
     * Runs as soon as an endpoint is chosen, before its query and body are decoded.
     * `endpointName` is the endpoint's class name. Not called when no endpoint matches.
     */
    handleRouteMatch?(request: Request, endpointName: string): void;
    /** Runs after a matching endpoint has decoded the request and before its handler. */
    handleDecodedRequest?(
        request: DecodedRequest<unknown, unknown, unknown>,
        endpoint: Endpoint<unknown, unknown, unknown, any>,
    ): Promise<void> | void;

    /**
     * Wrap dispatch and encoding, for example to establish an async context.
     * `run()` resolves once the response is encoded and rejects with the request's error.
     * RouterServer writes the response and handles that error afterwards, in the same
     * async context, so the context covers the whole request after parsing.
     */
    wrapRun?<T>(run: () => Promise<T>, request: Request): Promise<T>;
}
