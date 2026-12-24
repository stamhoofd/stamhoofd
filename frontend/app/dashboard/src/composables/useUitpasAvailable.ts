import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { Country } from '@stamhoofd/types/Country';
import { computed } from 'vue';

/**
 * Whether UiTPAS can be set up: it only exists in Belgium, and only applies to webshops.
 * What is already set up stays visible regardless.
 */
export default function useUitpasAvailable() {
    const organization = useRequiredOrganization();

    return computed(() => !!STAMHOOFD.domains.webshop && organization.value.address.country === Country.Belgium);
}
