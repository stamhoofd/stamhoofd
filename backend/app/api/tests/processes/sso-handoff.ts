import { generators } from 'openid-client';
import { SSOService } from '../../src/services/SSOService.js';

/** Stand in for the identity provider while exercising the real cookie and callback flow. */
export function setup() {
    SSOService.prototype.getClient = async () =>
        ({
            authorizationUrl({ state, nonce, code_challenge }: Record<string, string>) {
                return (
                    'https://idp.example/authorize?' +
                    new URLSearchParams({ state, nonce, code_challenge })
                );
            },
            async callback(
                _uri: string,
                params: Record<string, string>,
                checks: Record<string, string>,
            ) {
                if (
                    params.state !== checks.state ||
                    params.nonce !== checks.nonce ||
                    params.code_challenge !== generators.codeChallenge(checks.code_verifier)
                ) {
                    throw new Error('Unexpected OIDC state, nonce or verifier');
                }
                return {
                    claims: () => ({
                        sub: 'subject',
                        name: 'Test User',
                        email: 'handoff@example.com',
                        email_verified: true,
                    }),
                };
            },
        }) as any;
}
