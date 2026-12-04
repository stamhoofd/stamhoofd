import type { Response } from './Response.js';
import type { Request } from './Request.js';

export interface ResponseMiddleware {
    /**
     * Modify the reply the endpoint or error handler intends to send. Encoding and
     * writing can still fail, so its status is not necessarily the final HTTP status.
     */
    handleResponse(request: Request, response: Response, error?: Error): Promise<void> | void;
}
