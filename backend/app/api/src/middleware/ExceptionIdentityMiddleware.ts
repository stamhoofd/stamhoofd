import { exceptionRequest } from '@stamhoofd/node-application';
import type { Request, RequestMiddleware } from '@stamhoofd/node-endpoints';

import { ContextInstance } from '../helpers/Context.js';

/**
 * Tells the exception reporter who made the request, so it can count the affected
 * users of an error. The user and organization are read when a report is made, also
 * while the router handles the error.
 */
export const ExceptionIdentityMiddleware: RequestMiddleware = {
    wrapRun<T>(run: () => Promise<T>, request: Request) {
        const getIdentity = () => {
            const context = ContextInstance.getContextFromRequest(request);
            return {
                userId: context.user?.id,
                organizationId: context.organization?.id,
                // Only needed to tell visitors apart when there is no account.
                ip: context.user ? undefined : request.getIP(),
                userAgent: request.headers['user-agent'],
            };
        };
        return exceptionRequest.run({ getIdentity }, run);
    },
};
