import {
    ArrayDecoder,
    AutoEncoder,
    EnumDecoder,
    field,
    MapDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

import { MemberResponsibilityRecordBase } from './members/MemberResponsibilityRecord.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { getPermissionLevelNumber } from './PermissionLevel.js';
import { PermissionRole } from './PermissionRole.js';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    downgradeResourceKeys,
    PermissionsResourceKey,
    removeEventTypeResources,
    upgradeResourceKeys,
} from './PermissionsResourceType.js';
import { ResourcePermissions } from './ResourcePermissions.js';

export function getUnlistedResources(
    resourceType: PermissionsResourceType,
    permissions: { resources: Map<PermissionsResourceType, Map<string, ResourcePermissions>> },
    listedResources: { id: string }[],
): { id: string; name: string; type: PermissionsResourceType }[] {
    const resources = permissions.resources.get(resourceType);
    if (!resources) {
        return [];
    }

    const result: { id: string; name: string; type: PermissionsResourceType }[] = [];
    for (const [id, resource] of resources) {
        if (
            id !== PermissionsResourceKey.All &&
            id !== PermissionsResourceKey.CurrentPeriod &&
            !listedResources.find((r) => r.id === id)
        ) {
            result.push({ id, name: resource.resourceName, type: resourceType });
        }
    }
    return result;
}

export class Permissions extends AutoEncoder {
    /**
     * Automatically have all permissions (e.g. when someone created a new group)
     * Also allows creating new groups
     */
    @field({ decoder: new EnumDecoder(PermissionLevel) })
    level: PermissionLevel = PermissionLevel.None;

    @field({ decoder: new ArrayDecoder(PermissionRole), version: 60 })
    roles: PermissionRole[] = [];

    @field({ decoder: new ArrayDecoder(MemberResponsibilityRecordBase), version: 274 })
    responsibilities: MemberResponsibilityRecordBase[] = [];

    /**
     * Mostly for temporary access
     */
    @field({
        decoder: new MapDecoder(
            new EnumDecoder(PermissionsResourceType),
            new MapDecoder(
                // ID
                StringDecoder,
                ResourcePermissions,
            ),
        ),
        version: 249,
    })
    @field({
        decoder: new MapDecoder(
            new EnumDecoder(PermissionsResourceType),
            new MapDecoder(
                // ID
                StringDecoder,
                ResourcePermissions,
            ),
        ),
        version: 418,
        upgrade: upgradeResourceKeys,
        downgrade: downgradeResourceKeys,
        upgradePatch: upgradeResourceKeys,
        downgradePatch: downgradeResourceKeys,
    })
    @field({
        decoder: new MapDecoder(
            new EnumDecoder(PermissionsResourceType),
            new MapDecoder(
                // ID
                StringDecoder,
                ResourcePermissions,
            ),
        ),
        ...NextVersion,
        downgrade: removeEventTypeResources,
        downgradePatch: removeEventTypeResources,
    })
    resources: Map<PermissionsResourceType, Map<string, ResourcePermissions>> = new Map();

    static get full() {
        return Permissions.create({
            level: PermissionLevel.Full,
        });
    }

    hasRole(role: PermissionRole): boolean {
        return this.roles.find((r) => r.id === role.id) !== undefined;
    }

    add(other: Permissions) {
        if (getPermissionLevelNumber(this.level) < getPermissionLevelNumber(other.level)) {
            this.level = other.level;
        }

        for (const role of other.roles) {
            if (!this.roles.find((r) => r.id === role.id)) {
                this.roles.push(role.clone());
            }
        }

        for (const responsibility of other.responsibilities) {
            if (!this.responsibilities.find((r) => r.id === responsibility.id)) {
                this.responsibilities.push(responsibility.clone());
            }
        }
    }

    get isEmpty() {
        return (
            this.level === PermissionLevel.None &&
            this.roles.length === 0 &&
            this.responsibilities.length === 0 &&
            this.resources.size === 0
        );
    }
}
