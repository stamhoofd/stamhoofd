import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { useContext } from '../useContext';
import { useOrganization } from '../useOrganization';
import { OrganizationRegistrationPeriod } from '@stamhoofd/structures';
import { useRequestOwner } from './useRequestOwner';

export function usePatchOrganizationPeriods() {
    const context = useContext();
    const organization = useOrganization();
    const owner = useRequestOwner();

    return async (patch: PatchableArrayAutoEncoder<OrganizationRegistrationPeriod>, options: { periods?: OrganizationRegistrationPeriod[]; shouldRetry?: boolean; owner?: any; organizationId?: string | null } = {}) => {
        const organizationId = options.organizationId === undefined ? organization.value?.id : options.organizationId;
        const response = await (options.organizationId !== undefined && (options.organizationId !== (context.value.organization?.id ?? null)) ? context.value.getAuthenticatedServerForOrganization(options.organizationId) : context.value.authenticatedServer).request({
            method: 'PATCH',
            path: '/organization/registration-periods',
            body: patch,
            decoder: new ArrayDecoder(OrganizationRegistrationPeriod as Decoder<OrganizationRegistrationPeriod>),
            shouldRetry: options.shouldRetry ?? false,
            owner: options.owner ?? owner,
        });

        // If current organization in scope, make sure the in-memory version is updated
        organization.value?.updatePeriods(response.data);

        if (organization.value) {
            // We need to clear because there could be new periods
            organization.value.periods = undefined;
        }
        if (organizationId) {
            void GlobalEventBus.sendEvent('organization-periods-invalidated', organizationId);
        }

        if (options.periods) {
            for (const period of options.periods ?? []) {
                const updated = response.data.find(p => p.id === period.id);
                if (updated) {
                    period.deepSet(updated);
                }
            }
        }

        return response.data;
    };
}
