import { logs, SeverityNumber } from '@opentelemetry/api';
import type { ReportExceptionOptions } from '@stamhoofd/common-errors';
import {
    reportException,
    errorDiagnostics,
    isSimpleError,
    isSimpleErrors,
    SimpleError,
    SimpleErrors,
} from '@stamhoofd/common-errors';
import http from 'http';
import https from 'https';

import { AsyncLocalStorage } from 'node:async_hooks';
import { pipeline } from 'node:stream/promises';
import { EncodedResponse } from './EncodedResponse.js';
import { isReadableStream } from './isReadableStream.js';
import { Request } from './Request.js';
import type { RequestMiddleware } from './RequestMiddleware.js';
import { Response } from './Response.js';
import type { ResponseMiddleware } from './ResponseMiddleware.js';
import type { Router } from './Router.js';

const logger = logs.getLogger('@stamhoofd/node-endpoints');

type HttpsOptions = {
    key: Buffer;
    cert: Buffer;
};

const matchedEndpoints = new WeakMap<http.ServerResponse, string>();

function reportResponseFailure({
    boundary,
    error,
    body,
}: Required<Pick<ReportExceptionOptions, 'boundary' | 'error' | 'body'>>) {
    const attributes = { errorType: errorDiagnostics(error).errorType };
    try {
        if (error instanceof Error && 'code' in error) {
            const code = error.code;
            if (
                code === 'EPIPE' ||
                code === 'ECONNRESET' ||
                code === 'ERR_STREAM_DESTROYED' ||
                code === 'ERR_STREAM_PREMATURE_CLOSE'
            ) {
                logger.emit({ severityNumber: SeverityNumber.WARN, body, attributes });
                return;
            }
        }
    } catch {
        // A throwing code accessor cannot prevent response cleanup.
    }
    void reportException({ boundary, error, logger, body, attributes });
}

/**
 * Returns the endpoint class name captured on the Node response before decoding.
 * Available after route selection, even if decoding fails.
 */
export function matchedEndpointName(response: http.ServerResponse): string | undefined {
    return matchedEndpoints.get(response);
}

export class RouterServer {
    router: Router;
    server?: http.Server;
    defaultHeaders: http.OutgoingHttpHeaders = {};
    verbose = false;
    httpsOptions: HttpsOptions | null;

    requestMiddlewares: RequestMiddleware[] = [];
    responseMiddlewares: ResponseMiddleware[] = [];

    constructor(router: Router, option: HttpsOptions | null = null) {
        this.router = router;
        this.httpsOptions = option;
    }

    addResponseMiddleware(middleware: ResponseMiddleware) {
        this.responseMiddlewares.push(middleware);
    }

    addRequestMiddleware(middleware: RequestMiddleware) {
        this.requestMiddlewares.push(middleware);
    }

    errorToResponse(e: Error): Response<SimpleErrors> {
        const headers = {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache',
        };
        Object.assign(headers, this.defaultHeaders);

        // Todo: implement special errors to send custom status codes
        if (isSimpleError(e)) {
            return new Response(new SimpleErrors(e), e.statusCode ?? 400, headers);
        } else if (isSimpleErrors(e)) {
            return new Response(e, e.statusCode ?? 400, headers);
        }

        return new Response(
            new SimpleErrors(
                new SimpleError({
                    code: 'internal_error',
                    message: 'An internal error occurred',
                }),
            ),
            500,
            headers,
        );
    }

    async processError(res: http.ServerResponse, e: Error, request: Request) {
        void reportException({ error: e, boundary: 'backend.request', logger });
        const response = this.errorToResponse(e);

        // Process response middlewares
        for (const middleware of this.responseMiddlewares) {
            try {
                await middleware.handleResponse(request, response, e);
            } catch (error) {
                void reportException({
                    error,
                    boundary: 'backend.request.error_response_middleware',
                    logger,
                    body: 'Error in response middleware',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
        }

        // Make sure we hang up
        try {
            // Make sure we can also encode errors properly if no version was set in the request (prevents another error)
            request.setVersionIfNotSet();
            const encodedResponse = EncodedResponse.encode(response, request);
            if (res.headersSent) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Headers already sent, cannot send error to client',
                });

                // Somehow indicate to the client that something went wrong - since we already wrote the status code
                res.end();
            } else {
                this.setHead(res, encodedResponse);

                if (isReadableStream(encodedResponse.body)) {
                    const error = new Error('Cannot use Readable streams for error responses');
                    void reportException({
                        error,
                        boundary: 'backend.request.error_response_stream',
                        logger,
                        body: error.message,
                    });
                    res.end();
                } else {
                    res.end(encodedResponse.body);
                }
            }
        } catch (error) {
            reportResponseFailure({
                error,
                boundary: 'backend.request.error_response_write',
                body: 'Failed to end error response',
            });
            try {
                res.statusCode = 500;
                res.end('Internal server error');
            } catch (error) {
                reportResponseFailure({
                    error,
                    boundary: 'backend.request.error_response_fallback',
                    body: 'Failed to end error response with body',
                });

                // Try to hangup connection
                try {
                    res.socket?.end();
                } catch (error) {
                    reportResponseFailure({
                        error,
                        boundary: 'backend.request.error_response_close',
                        body: 'Failed to hangup connection',
                    });
                }
            }
        }
    }

    /**
     * Same as res.writeHead(response.status, response.headers), but without sending it to the client directly
     * allowing the server to delay setting the status code, if there are any errors, we can still update the status code
     */
    setHead(res: http.ServerResponse, response: EncodedResponse) {
        res.statusCode = response.status;

        // Removea all headers that were set already
        for (const header in res.getHeaders()) {
            res.removeHeader(header);
        }

        for (const [key, value] of Object.entries(response.headers)) {
            if (value === undefined) {
                continue;
            }

            res.setHeader(key, value);
        }
    }

    async requestListener(req: http.IncomingMessage, res: http.ServerResponse) {
        // Writing the reply, handling an error and the response end hooks happen after the
        // wrapRun middlewares return. They still run in the async context those set up.
        let requestContext: (<R>(run: () => R) => R) | undefined;
        const inRequestContext = <R>(work: () => R): R =>
            requestContext ? requestContext(work) : work();

        /** Tells the middlewares once how the response ended. A close before finish is an abort. */
        const responseEnded = () => {
            res.off('finish', responseEnded);
            res.off('close', responseEnded);
            const outcome = {
                status: res.headersSent ? res.statusCode : undefined,
                aborted: !res.writableFinished,
            };
            inRequestContext(() => {
                for (const middleware of this.requestMiddlewares) {
                    try {
                        middleware.onHttpResponseEnd?.(req, res, outcome);
                    } catch (error) {
                        void reportException({
                            error,
                            boundary: 'backend.request.end_middleware',
                            logger,
                            body: 'Error in response end middleware',
                        });
                    }
                }
            });
        };
        res.once('finish', responseEnded);
        res.once('close', responseEnded);

        try {
            let request: Request;
            let parsingIncomingRequest = false;
            try {
                for (const middleware of this.requestMiddlewares) {
                    middleware.onHttpRequestStart?.(req, res);
                }
                // Routing only understands origin-form targets ("/path"). Absolute-form, authority-form
                // and "*" targets are parsed differently by a proxy in front of us, which would let
                // a request skip a path rule there and still match a route here.
                if (!req.url?.startsWith('/')) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Rejected HTTP request target that is not a path',
                    });
                    res.statusCode = 400;
                    res.end();
                    return;
                }
                parsingIncomingRequest = true;
                request = Request.fromHttp(req);
            } catch (error) {
                const failure = {
                    body: 'Invalid incoming HTTP request',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                };
                if (parsingIncomingRequest) {
                    res.statusCode = 400;
                    logger.emit({ ...failure, severityNumber: SeverityNumber.WARN });
                } else {
                    res.statusCode = 500;
                    void reportException({
                        error,
                        boundary: 'backend.request.start_middleware',
                        logger,
                        ...failure,
                    });
                }
                res.end();
                return;
            }

            try {
                if (this.verbose) {
                    logger.emit({
                        severityNumber: SeverityNumber.DEBUG,
                        body: 'Processing HTTP request',
                    });
                }

                let run = async () => {
                    requestContext = AsyncLocalStorage.snapshot();

                    // Process response middlewares
                    for (const middleware of this.requestMiddlewares) {
                        if (middleware.handleRequest) {
                            await middleware.handleRequest(request);
                        }
                    }

                    const decoded = await this.router.decode(request, res, (name) => {
                        matchedEndpoints.set(res, name);
                        for (const middleware of this.requestMiddlewares) {
                            middleware.handleRouteMatch?.(request, name);
                        }
                    });
                    let response: Response;

                    if (!decoded) {
                        // Create a new response
                        response = this.errorToResponse(
                            new SimpleError({
                                code: 'not_found',
                                message: 'Endpoint not found',
                                statusCode: 404,
                            }),
                        );
                    } else {
                        const { endpoint, request: decodedRequest } = decoded;

                        for (const middleware of this.requestMiddlewares) {
                            if (middleware.handleDecodedRequest) {
                                await middleware.handleDecodedRequest(decodedRequest, endpoint);
                            }
                        }

                        response = await endpoint.handle(decodedRequest);
                    }

                    // Add default headers
                    for (const header in this.defaultHeaders) {
                        if (
                            this.defaultHeaders.hasOwnProperty(header) &&
                            !response.headers.hasOwnProperty(header)
                        ) {
                            response.headers[header] = this.defaultHeaders[header];
                        }
                    }

                    // Add cache control no cache
                    if (!response.headers['Cache-Control'])
                        response.headers['Cache-Control'] = 'no-cache';

                    // Process response middlewares
                    for (const middleware of this.responseMiddlewares) {
                        await middleware.handleResponse(request, response);
                    }

                    // Encode
                    const encodedResponse = EncodedResponse.encode(response, request);
                    return encodedResponse;
                };

                for (const middleware of this.requestMiddlewares) {
                    const currentRun = run;
                    const wrapRun = middleware.wrapRun;
                    run = wrapRun ? async () => wrapRun(currentRun, request) : currentRun;
                }

                const encodedResponse = await run();

                await inRequestContext(async () => {
                    // Write to client
                    this.setHead(res, encodedResponse);

                    if (isReadableStream(encodedResponse.body)) {
                        const stream = encodedResponse.body;
                        logger.emit({
                            severityNumber: SeverityNumber.INFO,
                            body: 'Streaming data to client',
                        });

                        await pipeline(stream, res);

                        logger.emit({
                            severityNumber: SeverityNumber.INFO,
                            body: 'Successfully streamed data to client',
                        });
                    } else {
                        res.end(encodedResponse.body);
                    }

                    // Write to logs
                    if (this.verbose) {
                        logger.emit({
                            severityNumber: SeverityNumber.INFO,
                            body: 'Finished writing HTTP response',
                        });
                    }
                });
            } catch (e) {
                await inRequestContext(() => this.processError(res, e, request));
                return;
            }
        } catch (error) {
            // Catch errors in error logic
            reportResponseFailure({
                error,
                boundary: 'backend.request.error_handler',
                body: 'Failed to handle HTTP request',
            });
        }
    }

    /** Starts the HTTP(S) listener; the bound address is reported at debug level. */
    listen(port: number) {
        if (this.server) {
            throw new Error('Already listening.');
        }
        if (this.httpsOptions) {
            this.server = https.createServer(this.httpsOptions, this.requestListener.bind(this));
        } else {
            this.server = http.createServer(this.requestListener.bind(this));
        }
        this.server.timeout = 10000;

        this.server.listen(port, '0.0.0.0', () => {
            logger.emit({
                severityNumber: SeverityNumber.DEBUG,
                body: 'HTTP server listening',
                attributes: { protocol: this.httpsOptions ? 'https' : 'http', port },
            });
        });
    }

    async close(): Promise<void> {
        logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Stopping HTTP listener' });
        return new Promise((resolve, reject) => {
            if (!this.server) {
                reject(new Error('Already stopped.'));
                return;
            }
            this.server.close((err) => {
                if (err) {
                    reject(err);
                    return;
                }
                resolve();
            });
            this.server = undefined;
        });
    }
}
