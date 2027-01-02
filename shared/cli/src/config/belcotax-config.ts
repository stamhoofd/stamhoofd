import path from 'node:path';
import type { BackendEnvironment } from '@stamhoofd/types/Environment';
import type { CliContext } from '../context/create-context.js';
import { read1PasswordCli } from '../runtime/one-password.js';
import { belcotaxRealm, readOrCreateBelcotaxClientKey } from '../services/sso-config.js';
import { isInternalContributor } from './internal-secrets.js';

/**
 * The client FOD registered for us in its acceptance environment, shared by every environment.
 * Each environment signs with its own key; FOD checks the client assertion with the JWKS URI of
 * staging, which also publishes the public key of local development (DevOps adds it to
 * `op://DevOps Development/Belcotax/public_keys`).
 */
export const belcotaxAcceptanceClientIdReference = 'op://DevOps Development/Belcotax/client_id';
export const belcotaxAcceptancePrivateKeyReference = 'op://Localhost/Belcotax/private_key';

type BelcotaxEnvironment = Pick<
    BackendEnvironment,
    'BELCOTAX_CLIENT_ID' | 'BELCOTAX_PRIVATE_KEY' | 'BELCOTAX_ISSUER'
>;

/**
 * What the development API connects to:
 * - FOD's acceptance environment, with the client and key from 1Password, when both hold:
 *   - this is the main worktree (the primary instance): FOD only accepts its redirect URI,
 *     `https://api.stamhoofd/oauth/belcotax`;
 *   - you can read both the client ID and the private key in 1Password. Not every internal
 *     contributor can, and external contributors (without a `.internal-contributor` file) make no
 *     1Password calls.
 * - otherwise the Keycloak realm of `stam sso start` and the mocked Belcotax API.
 *
 * Reading only one of the two fails, instead of silently falling back to the local realm.
 */
export async function buildBelcotaxEnvironment(
    context: CliContext,
    ssoDomain: string,
): Promise<BelcotaxEnvironment> {
    const acceptance =
        context.instance.primary && (await isInternalContributor(context.rootDir))
            ? await readAcceptanceClient(context)
            : null;

    if (!acceptance) {
        return {
            BELCOTAX_ISSUER: `https://${ssoDomain}/dex/realms/${belcotaxRealm}`,
            // Generated once per instance: the same key is in the Keycloak realm
            BELCOTAX_PRIVATE_KEY: (await readOrCreateBelcotaxClientKey(context))
                .privateJwk as BackendEnvironment['BELCOTAX_PRIVATE_KEY'],
        };
    }

    return {
        BELCOTAX_CLIENT_ID: acceptance.clientId,
        BELCOTAX_PRIVATE_KEY: parsePrivateKey(acceptance.privateKey),
    };
}

/**
 * Null when neither can be read: no access to them in 1Password
 */
async function readAcceptanceClient(
    context: CliContext,
): Promise<{ clientId: string; privateKey: string } | null> {
    const cacheDir = path.join(context.generatedDir, 'cache', '1password');
    const clientId = await read1PasswordCli(belcotaxAcceptanceClientIdReference, {
        optional: true,
        cacheDir,
        cacheMissing: true,
    });
    const privateKey = await read1PasswordCli(belcotaxAcceptancePrivateKeyReference, {
        optional: true,
        cacheDir,
        cacheMissing: true,
    });

    if (!clientId && !privateKey) {
        return null;
    }
    if (!clientId || !privateKey) {
        throw new Error(
            `The Belcotax client in 1Password is incomplete: ${clientId ? belcotaxAcceptancePrivateKeyReference : belcotaxAcceptanceClientIdReference} is missing`,
        );
    }
    return { clientId, privateKey };
}

function parsePrivateKey(value: string): BackendEnvironment['BELCOTAX_PRIVATE_KEY'] {
    // The error never includes the value: it is a secret
    const invalid = new Error(
        `${belcotaxAcceptancePrivateKeyReference} must be a private RSA key in JWK format (JSON)`,
    );

    let jwk: unknown;
    try {
        jwk = JSON.parse(value);
    } catch {
        throw invalid;
    }
    if (
        typeof jwk !== 'object' ||
        jwk === null ||
        !('kty' in jwk) ||
        jwk.kty !== 'RSA' ||
        !('d' in jwk)
    ) {
        throw invalid;
    }
    return jwk as BackendEnvironment['BELCOTAX_PRIVATE_KEY'];
}
