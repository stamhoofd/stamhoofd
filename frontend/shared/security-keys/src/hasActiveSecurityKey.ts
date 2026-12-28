import type { Decoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { EncryptionPublicKeys } from '@stamhoofd/structures';

/**
 * Whether the organization in scope, or the platform, has an active security key: without one nothing
 * can be encrypted.
 */
export async function hasActiveSecurityKey({ context, owner }: { context: SessionContext; owner: object }): Promise<boolean> {
    // On a platform, also inside an organization, data is encrypted for the keys of the platform
    const server = STAMHOOFD.userMode === 'platform'
        ? SessionContext.serverForOrganization(null)
        : context.server;
    try {
        await server.request({
            method: 'GET',
            path: '/encryption-keys/public',
            decoder: EncryptionPublicKeys as Decoder<EncryptionPublicKeys>,
            owner,
        });
        return true;
    } catch (error) {
        if ((isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('no_active_encryption_key')) {
            return false;
        }
        throw error;
    }
}
