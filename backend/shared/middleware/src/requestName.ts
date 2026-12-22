import { boundedMethod } from '@stamhoofd/node-application/http-method';

/** Names a request after its method and endpoint class or path, such as `POST CreateTokenEndpoint`. */
export function requestName(method: string | undefined, target?: string): string {
    const known = boundedMethod(method);
    return [known === '_OTHER' ? 'HTTP' : known, target].filter(Boolean).join(' ');
}
