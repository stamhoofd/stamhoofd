import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { createSecondarySessionProvide } from '@stamhoofd/components/context/createSecondarySessionProvide.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { Organization, Platform } from '@stamhoofd/structures';

/**
 * Build an authenticated session scoped to a specific organization, reusing the
 * tokens that are already stored for the current (platform) user.
 */
async function sessionForOrganization(organization: Organization, platform: Platform) {
    const session = await SessionContext.createFrom({ organization }, platform);
    await session.loadFromStorage();
    session.updateOrganization(organization);
    session._lastFetchedOrganization = new Date();
    return session;
}

/**
 * Returns a helper that gives a component a context scoped to a specific organization.
 *
 * Views like AdminsView rely on an organization scope being present in the injected
 * context (`$context`, `$organizationManager`, `$memberManager`).
 * In the admin dashboard the active context is the global/platform one, so we cannot
 * render those views directly. This helper sets a fresh, organization-scoped set of
 * managers on the given component and returns it. The component behaves as part of the
 * dashboard (`stamhoofd_app`), the rest of the injected context stays untouched.
 *
 * Usage:
 * ```ts
 * const wrapOrganizationContext = useWrapOrganization();
 *
 * defineRoutes([
 *     {
 *         url: 'beheerders',
 *         component: () => wrapOrganizationContext(organization, new ComponentWithProperties(AdminsView, {})),
 *     },
 * ]);
 * ```
 */
export function useWrapOrganization() {
    const platform = usePlatform();

    return async (organization: Organization, component: ComponentWithProperties): Promise<ComponentWithProperties> => {
        const session = await sessionForOrganization(organization, platform.value);

        // Don't wrap the component in a ModalStackComponent: that hides the close and back button of the container it is shown in.
        Object.assign(component.provide, await createSecondarySessionProvide(session, 'dashboard'));
        return component;
    };
}
