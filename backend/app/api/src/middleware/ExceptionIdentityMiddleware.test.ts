import { exceptionRequest } from '@stamhoofd/node-application';
import { Endpoint, Router, RouterServer } from '@stamhoofd/node-endpoints';
import nock from 'nock';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { ContextMiddleware } from './ContextMiddleware.js';
import { ExceptionIdentityMiddleware } from './ExceptionIdentityMiddleware.js';

type NoParams = Record<string, never>;

test('the exception reporter knows who made the request while the router handles its error', async () => {
    class FailingEndpoint extends Endpoint<NoParams, undefined, undefined, undefined> {
        protected doesMatch(): [true, NoParams] {
            return [true, {}];
        }

        async handle(): Promise<never> {
            throw new Error('request failed');
        }
    }
    const router = new Router();
    router.endpoints.push(new FailingEndpoint());
    const routerServer = new RouterServer(router);
    routerServer.addRequestMiddleware(ContextMiddleware);
    routerServer.addRequestMiddleware(ExceptionIdentityMiddleware);
    let identity: unknown;
    routerServer.addResponseMiddleware({
        handleResponse(_request, _response, error) {
            // The router calls this while it handles the error, after the wrappers returned.
            if (error) identity = exceptionRequest.getStore()?.getIdentity?.();
        },
    });
    const server = createServer(routerServer.requestListener.bind(routerServer)).listen(
        0,
        '127.0.0.1',
    );
    nock.enableNetConnect('127.0.0.1');
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
        const response = await fetch(`http://127.0.0.1:${address.port}/v1/fail`, {
            headers: { 'user-agent': 'test-agent' },
        });
        expect(response.status).toBe(500);
        // Without an account the visitor is told apart by address and browser.
        expect(identity).toEqual({
            userId: undefined,
            organizationId: undefined,
            ip: '127.0.0.1',
            userAgent: 'test-agent',
        });
        expect(exceptionRequest.getStore()).toBeUndefined();
    } finally {
        nock.disableNetConnect();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
});
