import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { SessionManager } from '@stamhoofd/frontend-application/SessionManager';
import type { Organization } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import PromiseView from '#containers/PromiseView.vue';
import { createSecondarySessionProvide } from '#context/createSecondarySessionProvide.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useOrganizationViewLoaders } from '#organizations/organizationViewLoaders.ts';

/**
 * Opens an organization like in the administration portal, from the dashboard of another organization.
 */
export function useShowOrganizationAsPlatformAdmin() {
    const present = usePresent();
    const auth = useAuth();
    const platform = usePlatform();
    const loaders = useOrganizationViewLoaders();

    function canShowOrganization(organization: Organization) {
        const tags = auth.getPlatformAccessibleOrganizationTags(PermissionLevel.Read);
        return tags === 'all' || tags.some(tag => organization.meta.tags.includes(tag.id));
    }

    /**
     * The view sends requests for the whole platform, which the session of the current organization can't do.
     * Views that are opened from it inherit this context.
     */
    async function createPlatformContext() {
        return await createSecondarySessionProvide(await SessionManager.getLastGlobalSession(platform.value), 'admin');
    }

    async function showOrganization(organization: Organization) {
        await present({
            components: [
                new ComponentWithProperties(NavigationController, {
                    root: new ComponentWithProperties(PromiseView, {
                        promise: async () => {
                            const [view, context] = await Promise.all([loaders.organization(), createPlatformContext()]);
                            return new ComponentWithProperties(view, {
                                organization,
                                getNext: () => null,
                                getPrevious: () => null,
                            }, { provide: context });
                        },
                    }),
                }),
            ],
            modalDisplayStyle: 'popup',
        });
    }

    return { canShowOrganization, showOrganization };
}
