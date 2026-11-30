import path from 'node:path';
import type { BackendEnvironment } from '@stamhoofd/types/Environment';
import type { CliContext } from '../context/create-context.js';
import { read1PasswordCli } from '../runtime/one-password.js';
import { belcotaxRealm, readOrCreateBelcotaxClientKey } from '../services/sso-config.js';

/**
 * The client FOD registered for us in its acceptance environment. FOD fetches the public key from the
 * JWKS URI of staging, so this has to be the private key staging uses.
 */
export const belcotaxAcceptanceClientIdReference = 'op://DevOps/Belcotax acceptance/client_id';
export const belcotaxAcceptancePrivateKeyReference = 'op://DevOps/Belcotax acceptance/private_key';

type BelcotaxEnvironment = Pick<
    BackendEnvironment,
    'BELCOTAX_ENVIRONMENT' | 'BELCOTAX_CLIENT_ID' | 'BELCOTAX_PRIVATE_KEY' | 'BELCOTAX_ISSUER'
>;

/**
 * `STAMHOOFD_BELCOTAX_ENVIRONMENT` picks what the development API connects to:
 * - `local` (default): the Keycloak realm of `stam sso start` and the mocked Belcotax API
 * - `acceptance`: FOD's acceptance environment, with the client and key from 1Password. Fails when
 *   they can't be read, instead of silently falling back to the local realm.
 */
export async function buildBelcotaxEnvironment(
    context: CliContext,
    ssoDomain: string,
): Promise<BelcotaxEnvironment> {
    const environment = process.env.STAMHOOFD_BELCOTAX_ENVIRONMENT ?? 'local';

    if (environment === 'local') {
        return {
            BELCOTAX_ENVIRONMENT: 'local',
            BELCOTAX_ISSUER: `https://${ssoDomain}/dex/realms/${belcotaxRealm}`,
            // Generated once per instance: the same key is in the Keycloak realm
            BELCOTAX_PRIVATE_KEY: (await readOrCreateBelcotaxClientKey(context))
                .privateJwk as BackendEnvironment['BELCOTAX_PRIVATE_KEY'],
        };
    }

    if (environment !== 'acceptance') {
        throw new Error(
            `STAMHOOFD_BELCOTAX_ENVIRONMENT must be "local" or "acceptance", not "${environment}"`,
        );
    }

    const cacheDir = path.join(context.generatedDir, 'cache', '1password');
    const clientId = await read1PasswordCli(belcotaxAcceptanceClientIdReference, { cacheDir });
    const privateKey = await read1PasswordCli(belcotaxAcceptancePrivateKeyReference, { cacheDir });

    return {
        BELCOTAX_ENVIRONMENT: 'acceptance',
        BELCOTAX_CLIENT_ID: clientId,
        BELCOTAX_PRIVATE_KEY: parsePrivateKey(privateKey),
    };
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
