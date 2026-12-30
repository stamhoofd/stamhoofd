import { useRequestOwner } from '@stamhoofd/frontend-application/useRequestOwner.ts';
import { useContext } from '@stamhoofd/frontend-session/useContext.ts';

import type { FreshAction } from './FreshAction.ts';
import type { SecondTouch } from './registerSecurityKey.ts';
import { registerSecurityKey } from './registerSecurityKey.ts';

/** Add a security key to the level of the session, after a fresh login. See `registerSecurityKey`. */
export function useRegisterSecurityKey(runFresh: FreshAction) {
    const context = useContext();
    const owner = useRequestOwner();

    return (options: { name: string; secondTouch: SecondTouch }) => registerSecurityKey({ context: context.value, owner, runFresh, ...options });
}
