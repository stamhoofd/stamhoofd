import { exceptionRequest } from '@stamhoofd/node-application';
import type { Request, RequestMiddleware } from '@stamhoofd/node-endpoints';

import { ContextInstance } from '../helpers/Context.js';

/**
 * This attaches a context to each request for authentication and authorization
 */
export const ContextMiddleware: RequestMiddleware = {
    wrapRun<T>(run: () => Promise<T>, request: Request) {
        const scope = exceptionRequest.getStore();
        if (scope) {
            const context = ContextInstance.getContextFromRequest(request);
            scope.getIdentity = () => ({
                userId: context.user?.id,
                organizationId: context.organization?.id,
                ip: context.user ? undefined : request.getIP(),
                userAgent: request.headers['user-agent'],
            });
        }
        return ContextInstance.start(request, run);
    },

    handleRequest() {
        // Noop
    },
};
