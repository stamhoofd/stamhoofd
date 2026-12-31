import type { Event, NamedObject, Organization, OrganizationTag, StamhoofdFilter } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { EventPeriodHelper, getEventTypes, PermissionsResourceKey } from '@stamhoofd/structures';
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';

export function useEventPermissions() {
    const auth = useAuth();
    const platform = usePlatform();
    const organization = useOrganization();
    const permissions = auth.permissions;

    /** Whether the user can add events. Access to one existing event gives no right to add another one. */
    function canCreateSome() {
        if (!permissions) {
            return false;
        }

        return permissions.hasAccessRightForSomeResourceOfType(PermissionsResourceType.OrganizationTags, AccessRight.EventWrite)
            || permissions.hasAccessRightForSomeResourceOfType(PermissionsResourceType.Groups, AccessRight.EventWrite)
            // A role keeps the access to a type that was deleted
            || getEventTypes({ platform: platform.value, organization: organization.value }).some(({ id }) => permissions.hasResourceAccessRight(PermissionsResourceType.EventTypes, id, AccessRight.EventWrite))
            || permissions.hasResourceAccess(PermissionsResourceType.Events, PermissionsResourceKey.CurrentPeriod, PermissionLevel.Write);
    }

    /**
     * Events that are accessible because of a permission on the event itself or on its type, on top of the group and tag based access.
     * Returns null when every event is writable this way.
     */
    function eventResourceFilters(): StamhoofdFilter[] | null {
        if (!permissions) {
            return [];
        }

        if (permissions.hasAccess(PermissionLevel.Read)) {
            return null;
        }

        const ids: string[] = [];
        const filters: StamhoofdFilter[] = [];

        for (const [id, resource] of permissions.resources.get(PermissionsResourceType.Events) ?? []) {
            if (!resource.hasAccess(PermissionLevel.Read)) {
                continue;
            }

            if (id === PermissionsResourceKey.All) {
                return null;
            }

            if (id === PermissionsResourceKey.CurrentPeriod) {
                filters.push(...auth.getPeriodsInUse(organization.value).map(period => EventPeriodHelper.getPeriodFilter(period)));
                continue;
            }

            ids.push(id);
        }

        if (ids.length > 0) {
            filters.push({ id: { $in: ids } });
        }

        const typeIds = [...permissions.resources.get(PermissionsResourceType.EventTypes) ?? []]
            .filter(([_, resource]) => resource.hasAccess(PermissionLevel.Read) || resource.hasAccessRight(AccessRight.EventWrite))
            .map(([id]) => id);

        // Deleted types apart: the filter can't show their name, so it would not show the name of the others either
        const knownIds = new Set(getEventTypes({ platform: platform.value, organization: organization.value }).map(t => t.id));
        for (const group of [typeIds.filter(id => knownIds.has(id)), typeIds.filter(id => !knownIds.has(id))]) {
            if (group.length > 0) {
                filters.push({ typeId: { $in: group } });
            }
        }

        return filters;
    }

    /** Every group of now, so also events that are not limited to some groups */
    function canWriteAllGroupEvents() {
        if (!permissions) {
            return false;
        }
        return permissions.hasResourceAccessRight(PermissionsResourceType.Groups, PermissionsResourceKey.CurrentPeriod, AccessRight.EventWrite);
    }

    /**
     * Write access through the event itself or its type, which doesn't depend on the groups or tags of the event.
     * `create` checks whether the event can be added, or can get its type. That needs more than access to this one event.
     */
    function canWriteEventResource(event: Event, { create = false }: { create?: boolean } = {}) {
        // National events are checked against the platform permissions and period, also inside an organization
        const isNational = event.organizationId === null;
        const eventPermissions = isNational ? auth.platformPermissions : permissions;
        if (!eventPermissions) {
            return false;
        }
        if (eventPermissions
            .forPeriod(auth.isEventPeriodInUse(event, isNational ? null : organization.value))
            .hasResourceAccess(PermissionsResourceType.Events, create && !isNational ? '' : event.id, PermissionLevel.Write)) {
            return true;
        }

        if (isNational) {
            return false;
        }

        return create
            ? eventPermissions.hasResourceAccessRight(PermissionsResourceType.EventTypes, event.typeId, AccessRight.EventWrite)
            : eventPermissions.hasResourceAccess(PermissionsResourceType.EventTypes, event.typeId, PermissionLevel.Write);
    }

    /**
     * Whether the event can get this type, when it is added or edited. Someone who organizes events for a group can use
     * every type, but only for that group.
     */
    function canUseType(event: Event, typeId: string) {
        if (!organization.value || event.organizationId !== organization.value.id) {
            // National events, and events of other organizations in the admin panel
            return true;
        }

        return (permissions?.hasAccessRightForSomeResourceOfType(PermissionsResourceType.Groups, AccessRight.EventWrite) ?? false)
            || canWriteEventResource(event.patch({ typeId }), { create: true });
    }

    function canWriteAllTagEvents() {
        if (!permissions) {
            return false;
        }
        return permissions.hasAccessRightForAllResourcesOfType(PermissionsResourceType.OrganizationTags, AccessRight.EventWrite);
    }

    function groupsToFilterEventsOn(): string[] | null {
        return canWriteAllGroupEvents() ? null : filterEventsOn(PermissionsResourceType.Groups);
    }

    function tagsToFilterEventsOn(): string[] | null {
        return filterEventsOn(PermissionsResourceType.OrganizationTags);
    }

    function isGroupEnabledOperatorFactory() {
        if (!permissions) {
            return () => false;
        }

        return (group: NamedObject) => permissions.hasResourceAccessRight(PermissionsResourceType.Groups, group.id, AccessRight.EventWrite);
    }

    function isTagEnabledPredicateFactory() {
        if (!permissions) {
            return () => false;
        }

        return (tag: OrganizationTag) => permissions.hasResourceAccessRight(PermissionsResourceType.OrganizationTags, tag.id, AccessRight.EventWrite);
    }

    function canAdminEventForExternalOrganization(organization: Organization) {
        const organizationPermissions = auth.user?.permissions?.forOrganization(organization, platform.value, auth.user?.email ?? null);
        return organizationPermissions?.hasAccessRight(AccessRight.EventWrite) ?? false;
    }

    function filterEventsOn(type: PermissionsResourceType): string[] | null {
        if (!permissions) {
            return null;
        }

        if (permissions.hasAccessRightForAllResourcesOfType(type, AccessRight.EventWrite)) {
            return null;
        }

        const result = new Set<string>();

        const ressources = permissions.resources.get(type);
        if (ressources) {
            for (const [tagId, permissions] of ressources.entries()) {
                if (permissions.hasAccessRight(AccessRight.EventWrite)) {
                    result.add(tagId);
                }
            }
        }

        return [...result];
    }

    return {
        canCreateSome,
        canWriteAllGroupEvents,
        canWriteEventResource,
        canUseType,
        canWriteAllTagEvents,
        isGroupEnabledOperatorFactory,
        isTagEnabledPredicateFactory,
        canAdminEventForExternalOrganization,
        tagsToFilterEventsOn,
        groupsToFilterEventsOn,
        eventResourceFilters,
    };
}
