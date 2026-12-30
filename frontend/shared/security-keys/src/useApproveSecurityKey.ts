import { useRequestOwner } from '@stamhoofd/frontend-application/useRequestOwner.ts';
import { useContext } from '@stamhoofd/frontend-session/useContext.ts';
import type { EncryptionKey } from '@stamhoofd/structures';

import { approveSecurityKey } from './approveSecurityKey.ts';
import type { FreshAction } from './FreshAction.ts';

/** Approve a pending security key with an active one, after a fresh login. See `approveSecurityKey`. */
export function useApproveSecurityKey(runFresh: FreshAction) {
    const context = useContext();
    const owner = useRequestOwner();

    return (key: EncryptionKey) => approveSecurityKey({ context: context.value, owner, runFresh, key });
}
