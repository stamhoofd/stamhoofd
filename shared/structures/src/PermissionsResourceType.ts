import { isPatchMap, PatchMap } from '@stamhoofd/common-encoding';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';

export const PermissionsResourceKey = {
    All: '$all',
    CurrentPeriod: '$currentPeriod',
} as const;

export type PermissionsResourceKey =
    (typeof PermissionsResourceKey)[keyof typeof PermissionsResourceKey];

export function isPeriodScopedResourceType(type: PermissionsResourceType): boolean {
    switch (type) {
        case PermissionsResourceType.Groups:
        case PermissionsResourceType.GroupCategories:
        case PermissionsResourceType.Events:
            return true;
        case PermissionsResourceType.Webshops:
        case PermissionsResourceType.OrganizationTags:
        case PermissionsResourceType.RecordCategories:
        case PermissionsResourceType.Senders:
        case PermissionsResourceType.EventTypes:
            return false;
        default: {
            const t: never = type;
            throw new Error('Unknown resource type ' + (t as string));
        }
    }
}

/**
 * Wildcard keys whose grants also apply to the resource with the given id (the id itself excluded).
 */
export function getWildcardResourceKeys(
    type: PermissionsResourceType,
    id: string,
): PermissionsResourceKey[] {
    if (id === PermissionsResourceKey.All) {
        return [];
    }
    if (id === PermissionsResourceKey.CurrentPeriod || !isPeriodScopedResourceType(type)) {
        return [PermissionsResourceKey.All];
    }
    return [PermissionsResourceKey.All, PermissionsResourceKey.CurrentPeriod];
}

/**
 * old key '' (meaning all resources) is replaced with:
 *  - '$currentPeriod' for period scoped resource types and
 *  - '$all' for non-period scoped resource types.
 */
export function upgradeResourceKeys<T>(
    resources: Map<PermissionsResourceType, Map<string, T> | null>,
): Map<PermissionsResourceType, Map<string, T> | null> {
    // Both map levels can independently be replacements or patches.
    const upgraded = isPatchMap(resources)
        ? new PatchMap<PermissionsResourceType, Map<string, T> | null>()
        : new Map<PermissionsResourceType, Map<string, T> | null>();

    for (const [type, values] of resources) {
        if (values === null) {
            upgraded.set(type, null);
            continue;
        }
        const upgradedValues = isPatchMap(values)
            ? new PatchMap<string, T>()
            : new Map<string, T>();

        for (const [id, value] of values) {
            if (id === '') {
                upgradedValues.set(
                    isPeriodScopedResourceType(type)
                        ? PermissionsResourceKey.CurrentPeriod
                        : PermissionsResourceKey.All,
                    value,
                );
                continue;
            }
            upgradedValues.set(id, value);
        }

        upgraded.set(type, upgradedValues);
    }

    return upgraded;
}

/**
 * Clients before version 418 only know one wildcard: '' (meaning all resources).
 */
export function downgradeResourceKeys<T>(
    resources: Map<PermissionsResourceType, Map<string, T> | null>,
): Map<PermissionsResourceType, Map<string, T> | null> {
    const downgraded = isPatchMap(resources)
        ? new PatchMap<PermissionsResourceType, Map<string, T> | null>()
        : new Map<PermissionsResourceType, Map<string, T> | null>();

    for (const [type, values] of resources) {
        if (values === null) {
            downgraded.set(type, null);
            continue;
        }
        const downgradedValues = isPatchMap(values)
            ? new PatchMap<string, T>()
            : new Map<string, T>();

        for (const [id, value] of values) {
            if (id === PermissionsResourceKey.All) {
                downgradedValues.set('', value);
                continue;
            }

            if (id === PermissionsResourceKey.CurrentPeriod) {
                // when both the current period and the all value are set, only keep the all value
                if (!values.has(PermissionsResourceKey.All)) {
                    downgradedValues.set('', value);
                }
                continue;
            }

            downgradedValues.set(id, value);
        }

        downgraded.set(type, downgradedValues);
    }

    return downgraded;
}

/**
 * Clients before event types existed as a resource can't decode that resource type.
 */
export function removeEventTypeResources<T>(
    resources: Map<PermissionsResourceType, T>,
): Map<PermissionsResourceType, T> {
    if (!resources.has(PermissionsResourceType.EventTypes)) {
        return resources;
    }
    const downgraded = isPatchMap(resources)
        ? new PatchMap<PermissionsResourceType, T>()
        : new Map<PermissionsResourceType, T>();
    for (const [type, value] of resources) {
        if (type !== PermissionsResourceType.EventTypes) {
            downgraded.set(type, value);
        }
    }
    return downgraded;
}

export function getPermissionResourceTypeName(
    type: PermissionsResourceType,
    plural = true,
): string {
    switch (type) {
        case PermissionsResourceType.Webshops:
            return plural ? 'webshops' : 'webshop';
        case PermissionsResourceType.Events:
            return plural ? $t('%Zsr') : $t('%Zt1');
        case PermissionsResourceType.EventTypes:
            return plural ? $t('types van activiteiten') : $t('type activiteit');
        case PermissionsResourceType.Groups:
            return plural ? $t('%n1') : $t('%14Z');
        case PermissionsResourceType.GroupCategories:
            return plural ? $t('%15H') : $t('%n2');
        case PermissionsResourceType.OrganizationTags:
            return plural ? $t('%2C') : $t('%2T');
        case PermissionsResourceType.RecordCategories:
            return plural ? $t('%n3') : $t('%n4');
        case PermissionsResourceType.Senders:
            return plural ? $t('%1DI') : $t('%1DJ');
    }
}

export function getConfigurableAccessRightsForResourceType(
    type: PermissionsResourceType,
): AccessRight[] {
    switch (type) {
        case PermissionsResourceType.Senders:
            return [AccessRight.SendMessages];
        case PermissionsResourceType.EventTypes:
            return [AccessRight.EventWrite];
    }

    return [];
}

export function getConfigurablePermissionLevelsForResourceType(
    type: PermissionsResourceType,
): PermissionLevel[] {
    switch (type) {
        case PermissionsResourceType.Senders:
            return [PermissionLevel.None, PermissionLevel.Read, PermissionLevel.Write];
    }
    return [
        PermissionLevel.None,
        PermissionLevel.Read,
        PermissionLevel.Write,
        PermissionLevel.Full,
    ];
}

export function getDefaultAccessRightsForResourceType(
    type: PermissionsResourceType,
): AccessRight[] {
    switch (type) {
        case PermissionsResourceType.Senders:
            return [AccessRight.SendMessages];
    }

    return [];
}

export function getDefaultPermissionLevelForResourceType(
    type: PermissionsResourceType,
): PermissionLevel {
    switch (type) {
        case PermissionsResourceType.Senders:
            return PermissionLevel.None;
    }
    return PermissionLevel.Full;
}
