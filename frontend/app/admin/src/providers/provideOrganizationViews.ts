import { useProvideOrganizationViewLoaders } from '@stamhoofd/components/organizations/organizationViewLoaders.ts';

export function useProvideOrganizationViews() {
    useProvideOrganizationViewLoaders({
        organization: async () => (await import('../views/organizations/OrganizationView.vue')).default,
    });
}
