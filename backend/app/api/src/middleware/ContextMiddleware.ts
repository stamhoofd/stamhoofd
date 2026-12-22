import { exceptionRequest } from '@stamhoofd/node-application';
import type { Request, RequestMiddleware } from '@stamhoofd/node-endpoints';

import { ContextInstance } from '../helpers/Context.js';

/**
 * This attaches a context to each request for authentication and authorization
 */
export const ContextMiddleware: RequestMiddleware = {
    wrapRun<T>(run: () => Promise<T>, request: Request) {
        const context = ContextInstance.getContextFromRequest(request);
        // The exception reporter reads who made the request, also while the router handles the error.
        const identity = {
            getIdentity: () => ({
                userId: context.user?.id,
                organizationId: context.organization?.id,
                ip: context.user ? undefined : request.getIP(),
                userAgent: request.headers['user-agent'],
            }),
        };
        const scope = exceptionRequest.getStore();
        if (scope) {
            Object.assign(scope, identity);
            return ContextInstance.start(request, run);
        }
        return exceptionRequest.run(identity, () => ContextInstance.start(request, run));
    },

    handleRequest() {
        // Noop
    },
};
