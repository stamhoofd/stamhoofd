import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { Organization } from '@stamhoofd/structures';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { useContext } from '../hooks/useContext';

/** Patch the organization in the current session. Set `cancelOnUnmount: false` for saves that must finish after the view closes. */
export function usePatchOrganization() {
    const context = useContext();
    const owner = useRequestOwner();

    return async function patch(patch: AutoEncoderPatchType<Organization>, options: { shouldRetry?: boolean; cancelOnUnmount?: boolean } = {}) {
        const session = context.value;
        const organization = session.organization;
        if (!organization) {
            throw new SimpleError({
                code: 'no_organization',
                message: 'No organization loaded',
            });
        }

        patch.id = organization.id;

        const response = await session.authenticatedServer.request({
            method: 'PATCH',
            path: '/organization',
            body: patch,
            decoder: Organization as Decoder<Organization>,
            shouldRetry: options.shouldRetry ?? false,
            owner: options.cancelOnUnmount === false ? undefined : owner,
        });

        // Updates the reactive organization and notifies the session's storage listener.
        session.updateOrganization(response.data);

        if (patch.period) {
            // Clear cached periods
            organization.periods = undefined;
            void GlobalEventBus.sendEvent('organization-periods-invalidated', patch.id);
        }

        await GlobalEventBus.sendEvent('organization-updated', organization);
    };
}
