import { isSimpleError, isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import type { NamedObject } from '../Event.js';
import type { LoadedPermissions } from '../LoadedPermissions.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { PermissionsResourceKey } from '../PermissionsResourceType.js';
import type { Platform } from '../Platform.js';
import type { OrganizationForPermissionCalculation, UserPermissions } from '../UserPermissions.js';

interface EventDataForPermission {
    id: string;
    typeId: string;
    organizationId: string | null;
    meta: {
        defaultAgeGroupIds: string[] | null;
        groups: NamedObject[] | null;
        organizationTagIds: string[] | null;
    };
}

export class EventPermissionChecker {
    /**
     * Will throw error if not allowed to edit/add/delete this event
     * @param event
     * @returns Organization if event for specific organization, else null
     * @throws error if not allowed to write this event
     */
    static async checkEventAccessAsync<O extends OrganizationForPermissionCalculation>(
        event: EventDataForPermission,
        {
            getOrganization,
            userPermissions,
            userEmail,
            platform,
            isPeriodInUse,
            create = false,
            throughType = true,
        }: {
            getOrganization: (id: string) => Promise<O>;
            userPermissions: UserPermissions | null;
            userEmail: string | null;
            platform: Platform;
            isPeriodInUse: boolean;
            /** Checks whether the event can be added, instead of edited */
            create?: boolean;
            /** Whether access to the type of the event is enough */
            throughType?: boolean;
        },
    ): Promise<O | null> {
        if (!userPermissions) {
            throw new SimpleError({
                code: 'permission_denied',
                message: $t('%qQ'),
                statusCode: 403,
            });
        }

        if (event.organizationId !== null) {
            let organization: O;

            try {
                organization = await getOrganization(event.organizationId);
            } catch (error) {
                throw new SimpleError({
                    code: 'not_found',
                    message: 'Organization not found',
                    human: $t('%DY'),
                });
            }

            this.throwIfNoPermissionToWriteEventForOrganization(
                event,
                organization,
                platform,
                userPermissions,
                userEmail,
                isPeriodInUse,
                create,
                throughType,
            );
            return organization;
        }

        this.throwIfNoPermissionToWriteNationalOrRegionalEvent(
            event,
            userPermissions,
            userEmail,
            platform,
            isPeriodInUse,
        );
        return null;
    }

    /**
     * Will throw error if not allowed to edit/add/delete this event
     * @param event
     * @throws error if not allowed to write this event
     */
    static throwIfNoPermissionToWriteEvent<O extends OrganizationForPermissionCalculation>(
        event: EventDataForPermission,
        {
            organization,
            userPermissions,
            userEmail,
            platform,
            isPeriodInUse,
            create = false,
        }: {
            organization: O | null;
            userPermissions: UserPermissions | null;
            userEmail: string | null;
            platform: Platform;
            isPeriodInUse: boolean;
            /** Checks whether the event can be added, instead of edited */
            create?: boolean;
        },
    ): void {
        if (!userPermissions) {
            throw new SimpleError({
                code: 'permission_denied',
                message: $t('%qQ'),
                statusCode: 403,
            });
        }

        if (event.organizationId !== null) {
            if (organization === null) {
                throw new Error('Organization not specified.');
            }
            this.throwIfNoPermissionToWriteEventForOrganization(
                event,
                organization,
                platform,
                userPermissions,
                userEmail,
                isPeriodInUse,
                create,
            );
        } else {
            this.throwIfNoPermissionToWriteNationalOrRegionalEvent(
                event,
                userPermissions,
                userEmail,
                platform,
                isPeriodInUse,
            );
        }
    }

    static hasPermissionToWriteEvent<O extends OrganizationForPermissionCalculation>(
        event: EventDataForPermission,
        options: {
            organization: O | null;
            userPermissions: UserPermissions | null;
            userEmail: string | null;
            platform: Platform;
            isPeriodInUse: boolean;
            /** Checks whether the event can be added, instead of edited */
            create?: boolean;
        },
    ): boolean {
        try {
            this.throwIfNoPermissionToWriteEvent(event, options);
        } catch (error) {
            if (isSimpleError(error) || isSimpleErrors(error)) {
                return false;
            }
            throw error;
        }

        return true;
    }

    private static throwIfNoPermissionToWriteEventForOrganization<
        O extends OrganizationForPermissionCalculation,
    >(
        event: EventDataForPermission,
        organization: O,
        platform: Platform,
        userPermissions: UserPermissions,
        userEmail: string | null,
        isPeriodInUse: boolean,
        create: boolean,
        throughType = true,
    ): void {
        const accessRight: AccessRight = AccessRight.EventWrite;

        if (event.organizationId !== organization.id) {
            throw new SimpleError({
                code: 'permission_denied',
                message: $t('%qR'),
                statusCode: 403,
            });
        }

        const organizationPermissions = userPermissions.forOrganization(
            organization,
            platform,
            userEmail,
        );

        if (!organizationPermissions) {
            throw new SimpleError({
                code: 'permission_denied',
                message: $t('%qS'),
                statusCode: 403,
            });
        }

        // Access to this one event gives no right to add it, or to turn it into another type
        const eventId = create ? '' : event.id;
        if (this.hasWriteAccessToEventResource(organizationPermissions, eventId, isPeriodInUse)) {
            return;
        }

        if (
            throughType &&
            this.hasAccessToEventType(organizationPermissions, event.typeId, create)
        ) {
            return;
        }

        if (event.meta.groups === null) {
            if (
                !organizationPermissions.hasResourceAccessRight(
                    PermissionsResourceType.Groups,
                    PermissionsResourceKey.CurrentPeriod,
                    accessRight,
                )
            ) {
                throw new SimpleError({
                    code: 'permission_denied',
                    message: $t('%qS'),
                    statusCode: 403,
                });
            }
        } else {
            for (const group of event.meta.groups) {
                if (
                    !organizationPermissions.hasResourceAccessRight(
                        PermissionsResourceType.Groups,
                        group.id,
                        accessRight,
                    )
                ) {
                    throw new SimpleError({
                        code: 'permission_denied',
                        message: $t('%qT'),
                        statusCode: 403,
                    });
                }
            }
        }
    }

    /**
     * Access through the type of the event, on top of the access through its groups. Editing needs write access, adding
     * needs the right to create events.
     */
    private static hasAccessToEventType(
        permissions: LoadedPermissions,
        typeId: string,
        create: boolean,
    ): boolean {
        return create
            ? permissions.hasResourceAccessRight(
                  PermissionsResourceType.EventTypes,
                  typeId,
                  AccessRight.EventWrite,
              )
            : permissions.hasResourceAccess(
                  PermissionsResourceType.EventTypes,
                  typeId,
                  PermissionLevel.Write,
              );
    }

    private static hasWriteAccessToEventResource(
        permissions: LoadedPermissions,
        eventId: string,
        isPeriodInUse: boolean,
    ): boolean {
        return permissions
            .forPeriod(isPeriodInUse)
            .hasResourceAccess(PermissionsResourceType.Events, eventId, PermissionLevel.Write);
    }

    private static throwIfNoPermissionToWriteNationalOrRegionalEvent(
        event: EventDataForPermission,
        userPermissions: UserPermissions,
        userEmail: string | null,
        platform: Platform,
        isPeriodInUse: boolean,
    ): void {
        const accessRight: AccessRight = AccessRight.EventWrite;
        const platformPermissions = userPermissions.forPlatform(platform, userEmail);
        if (!platformPermissions) {
            throw new SimpleError({
                code: 'permission_denied',
                message: $t('%qU'),
                statusCode: 403,
            });
        }

        if (this.hasWriteAccessToEventResource(platformPermissions, event.id, isPeriodInUse)) {
            return;
        }

        // organization tags
        if (event.meta.organizationTagIds === null) {
            if (
                !platformPermissions.hasResourceAccessRight(
                    PermissionsResourceType.OrganizationTags,
                    PermissionsResourceKey.All,
                    accessRight,
                )
            ) {
                throw new SimpleError({
                    code: 'permission_denied',
                    message: $t('%qV'),
                    statusCode: 403,
                });
            }
        } else {
            for (const tagId of event.meta.organizationTagIds) {
                if (
                    !platformPermissions.hasResourceAccessRight(
                        PermissionsResourceType.OrganizationTags,
                        tagId,
                        accessRight,
                    )
                ) {
                    throw new SimpleError({
                        code: 'permission_denied',
                        message: $t('%qW'),
                        statusCode: 403,
                    });
                }
            }
        }
    }
}
