<template>
    <STListItem element-name="label" :selectable="true" class="left-center smartphone-wrap">
        <template #left>
            <Checkbox v-model="selected" :disabled="locked" />
        </template>
        <template v-if="type === 'resource'">
            <h2 class="style-title-list">
                {{ resource.name || $t('%CL') }}
            </h2>
            <p v-if="resource.description" class="style-description-small">
                {{ resource.description }}
            </p>
            <p v-if="isEditingUserPermissions" class="style-description-small">
                {{ capitalizeFirstLetter(getPermissionResourceTypeName(resource.type, false)) }}
            </p>
        </template>
        <template v-else>
            <h2 v-if="role instanceof PermissionRoleDetailed" class="style-title-list">
                {{ role.name }}
            </h2>
            <p v-if="isMe" class="style-description-small">
                {{ $t('%ZM') }}
            </p>
        </template>

        <p v-if="unlisted" class="style-description-small">
            {{ $t('%Bi') }}
        </p>

        <template #right>
            <div v-if="selected">
                <button class="button text" type="button" @click.stop.prevent="choosePermissions($event)">
                    <span>{{ levelText }}</span>
                    <span class="icon arrow-down-small" />
                </button>
            </div>
        </template>
    </STListItem>
</template>

<script setup lang="ts">
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { PatchMap } from '@stamhoofd/common-encoding';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useEmitPatch } from '#hooks/useEmitPatch.ts';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { AccessRightHelper, PermissionRoleDetailed, Permissions, PermissionsResourceKey, ResourcePermissions, getConfigurableAccessRightsForResourceType, getConfigurablePermissionLevelsForResourceType, getDefaultAccessRightsForResourceType, getDefaultPermissionLevelForResourceType, getPermissionLevelName, getPermissionLevelNumber, getPermissionResourceTypeName, getWildcardResourceKeys, maximumPermissionlevel } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed } from 'vue';

const props = withDefaults(defineProps<{
    resource: { id: string; name: string; type: PermissionsResourceType; description?: string };
    role: PermissionRoleDetailed | Permissions;
    inheritedRoles?: (PermissionRoleDetailed | Permissions)[];
    type: 'resource' | 'role'; // whether we show the name of the role or the resource
    configurableAccessRights?: AccessRight[] | null;
    configurablePermissionLevels?: PermissionLevel[] | null;
    unlisted?: boolean;
    defaultLevel?: PermissionLevel | null;
    defaultAccessRights?: AccessRight[] | null;
    /**
     * False when the resource is not (or not known to be) in the period in use: $currentPeriod grants then don't lock the row.
     */
    inCurrentPeriod?: boolean;
}>(), {
    inheritedRoles: () => [],
    configurableAccessRights: null,
    configurablePermissionLevels: null,
    defaultLevel: null,
    defaultAccessRights: null,
    unlisted: false,
    inCurrentPeriod: true,
});

const configurableAccessRights = props.configurableAccessRights ?? getConfigurableAccessRightsForResourceType(props.resource.type);
const configurablePermissionLevels = props.configurablePermissionLevels ?? getConfigurablePermissionLevelsForResourceType(props.resource.type);
const defaultLevel = props.defaultLevel ?? getDefaultPermissionLevelForResourceType(props.resource.type);
const defaultAccessRights = props.defaultAccessRights ?? getDefaultAccessRightsForResourceType(props.resource.type);

const emit = defineEmits(['patch:role']);
const { patched: role, addPatch, createPatch } = useEmitPatch<PermissionRoleDetailed | Permissions>(props, emit, 'role');
const auth = useAuth();
const isEditingUserPermissions = (role.value instanceof Permissions);

const isMe = computed(() => {
    if (role.value instanceof Permissions) {
        return false;
    }
    const realRole = role.value;
    return !!auth.unloadedPermissions?.roles.find(r => r.id === realRole.id);
});

const resourcePermissions = computed(() => role.value.resources.get(props.resource.type)?.get(props.resource.id));

const wildcardKeys = computed(() => getWildcardResourceKeys(props.resource.type, props.resource.id).filter(key => props.inCurrentPeriod || key !== PermissionsResourceKey.CurrentPeriod));

function getWildcardPermissions(permissions: PermissionRoleDetailed | Permissions): ResourcePermissions[] {
    const resources = permissions.resources.get(props.resource.type);
    return wildcardKeys.value.map(key => resources?.get(key)).filter(p => p !== undefined);
}

const lockedMinimumLevel = computed(() => {
    const levels = [role.value.level, ...getWildcardPermissions(role.value).map(p => p.level)];

    for (const inheritedRole of props.inheritedRoles) {
        levels.push(
            inheritedRole.level,
            ...getWildcardPermissions(inheritedRole).map(p => p.level),
            inheritedRole.resources.get(props.resource.type)?.get(props.resource.id)?.level ?? PermissionLevel.None,
        );
    }

    return maximumPermissionlevel(...levels);
});

const lockedAccessRights = computed(() => {
    const inherited = props.inheritedRoles.flatMap(role => [
        ...getWildcardPermissions(role),
        role.resources.get(props.resource.type)?.get(props.resource.id),
    ]);
    return [...new Set([...getWildcardPermissions(role.value), ...inherited].flatMap(p => p?.accessRights ?? []))];
});

const permissionLevel = computed({
    get: () => {
        const base = resourcePermissions.value?.level ?? PermissionLevel.None;
        const inherited = lockedMinimumLevel.value;

        if (getPermissionLevelNumber(base) < getPermissionLevelNumber(inherited)) {
            return inherited;
        }

        return base;
    },
    set: (level: PermissionLevel) => {
        if (permissionLevel.value === level) {
            return;
        }

        if (getPermissionLevelNumber(level) < getPermissionLevelNumber(lockedMinimumLevel.value)) {
            return;
        }

        const patch = createPatch();
        if (level === PermissionLevel.None) {
            // Delete the resource if no access rights
            if (resourcePermissions.value?.accessRights.length) {
                // Keep it but set the level
            } else {
                // Delete it
                const subPatch = new PatchMap<string, AutoEncoderPatchType<ResourcePermissions> | ResourcePermissions | null>();
                subPatch.set(props.resource.id, null);
                patch.resources!.set(props.resource.type, subPatch);
                addPatch(patch);
                return;
            }
        }

        const subPatch = new PatchMap<string, AutoEncoderPatchType<ResourcePermissions> | ResourcePermissions | null>();

        if (resourcePermissions.value) {
            subPatch.set(props.resource.id, ResourcePermissions.patch({
                resourceName: props.resource.name,
                level,
            }));
        } else {
            subPatch.set(props.resource.id, ResourcePermissions.create({
                resourceName: props.resource.name,
                level,
            }));
        }

        patch.resources!.set(props.resource.type, subPatch);
        addPatch(patch);
    },
});

const accessRightsMap: Map<AccessRight, Ref<boolean>> = new Map();

for (const accessRight of configurableAccessRights) {
    const hasAccessRight = computed({
        get: () => resourcePermissions?.value?.accessRights?.includes(accessRight) ?? false,
        set: (enable: boolean) => {
            if (hasAccessRight.value === enable) {
                return;
            }

            const subPatch = new PatchMap<string, AutoEncoderPatchType<ResourcePermissions> | ResourcePermissions | null>();

            if (resourcePermissions.value) {
                const p = ResourcePermissions.patch({
                    resourceName: props.resource.name,
                });
                if (enable) {
                    p.accessRights.addDelete(accessRight); // prevent creating duplicates
                    p.accessRights.addPut(accessRight);
                } else {
                    p.accessRights.addDelete(accessRight);
                    p.accessRights.addDelete(accessRight); // auto correct duplicates
                }
                subPatch.set(props.resource.id, p);
            } else {
                subPatch.set(props.resource.id, ResourcePermissions.create({
                    resourceName: props.resource.name,
                    level: PermissionLevel.None,
                    accessRights: [accessRight],
                }));
            }

            const patch = createPatch();
            patch.resources!.set(props.resource.type, subPatch);
            addPatch(patch);
        },
    });
    accessRightsMap.set(accessRight, hasAccessRight);
}

const locked = computed(() => {
    return lockedMinimumLevel.value !== PermissionLevel.None || lockedAccessRights.value.length > 0;
});

const selected = computed({
    get: () => lockedMinimumLevel.value !== PermissionLevel.None || lockedAccessRights.value.length > 0 || (!!resourcePermissions.value && (resourcePermissions.value.level !== PermissionLevel.None || !!resourcePermissions.value?.accessRights.length)),
    set: (value: boolean) => {
        if (value === selected.value) {
            return;
        }
        if (locked.value) {
            return;
        }

        if (value) {
            if (defaultLevel) {
                permissionLevel.value = defaultLevel;
            } else {
                permissionLevel.value = configurablePermissionLevels.find(l => l !== PermissionLevel.None) ?? PermissionLevel.Read;
            }
            for (const accessRight of defaultAccessRights) {
                accessRightsMap.get(accessRight)!.value = true;
            }
        } else {
            // Delete it
            const patch = createPatch();
            const subPatch = new PatchMap<string, AutoEncoderPatchType<ResourcePermissions> | ResourcePermissions | null>();
            subPatch.set(props.resource.id, null);
            patch.resources!.set(props.resource.type, subPatch);
            addPatch(patch);
        }
    },
});

const allAccessRights = computed(() => {
    const specificAccessRights = resourcePermissions.value?.accessRights ?? [];
    const inheritedAccessRights = lockedAccessRights.value;
    return [...new Set([...specificAccessRights, ...inheritedAccessRights])];
});

/** For a type of events, the level already tells who can view and edit the events. The right only adds creating them. */
function grantsCreatingEvents(right: AccessRight) {
    return props.resource.type === PermissionsResourceType.EventTypes && right === AccessRight.EventWrite;
}

function getAccessRightShortName(right: AccessRight) {
    return grantsCreatingEvents(right) ? $t('aanmaken') : AccessRightHelper.getNameShort(right);
}

const levelText = computed(() => {
    switch (permissionLevel.value) {
        case PermissionLevel.None: {
            // Loop over all access rights
            const accessRights = allAccessRights.value;
            if (accessRights.length) {
                return accessRights.map(r => getAccessRightShortName(r)).join(' + ');
            }
            return $t('%GV'); // Special translation
        }
        case PermissionLevel.Read: {
            const rights = [getPermissionLevelName(PermissionLevel.Read, props.resource.type)];
            const accessRights = allAccessRights.value;

            for (const right of accessRights) {
                const base = AccessRightHelper.autoGrantRightForLevel(right);
                if (!base || getPermissionLevelNumber(base) > getPermissionLevelNumber(PermissionLevel.Read)) {
                    // This is not automatically granted for read permissions
                    rights.push(getAccessRightShortName(right));
                }
            }

            return rights.join(' + ');
        }
        case PermissionLevel.Write: {
            const rights = [getPermissionLevelName(PermissionLevel.Write, props.resource.type)];
            const accessRights = allAccessRights.value;

            for (const right of accessRights) {
                const base = AccessRightHelper.autoGrantRightForLevel(right);
                if (!base || getPermissionLevelNumber(base) > getPermissionLevelNumber(PermissionLevel.Write)) {
                    // This is not automatically granted for read permissions
                    rights.push(getAccessRightShortName(right));
                }
            }

            return rights.join(' + ');
        }
        case PermissionLevel.Full: {
            const rights = [getPermissionLevelName(PermissionLevel.Full, props.resource.type)];
            const accessRights = allAccessRights.value;

            for (const right of accessRights) {
                const base = AccessRightHelper.autoGrantRightForLevel(right);
                if (!base || getPermissionLevelNumber(base) > getPermissionLevelNumber(PermissionLevel.Full)) {
                    // This is not automatically granted for read permissions
                    rights.push(getAccessRightShortName(right));
                }
            }

            return rights.join(' + ');
        }
        default: {
            const _exhaustiveCheck: never = permissionLevel.value;
            return _exhaustiveCheck;
        }
    }
});

function contextMenuItemForLevel(level: PermissionLevel) {
    return new ContextMenuItem({
        selected: permissionLevel.value === level,
        name: getPermissionLevelName(level, props.resource.type),
        disabled: getPermissionLevelNumber(level) < getPermissionLevelNumber(lockedMinimumLevel.value),
        action: () => {
            permissionLevel.value = level;
        },
    });
}

const choosePermissions = async (event: MouseEvent) => {
    const showAccessRights = configurableAccessRights;

    const contextMenu = new ContextMenu([
        // Base levels
        ...(configurablePermissionLevels.length > 0
            ? [
                    configurablePermissionLevels.map((level) => {
                        return contextMenuItemForLevel(level);
                    }),
                ]
            : []),

        // Access rights
        ...(showAccessRights.length > 0
            ? [
                    showAccessRights.map((accessRight) => {
                        const baseLevel = AccessRightHelper.autoGrantRightForLevel(accessRight);
                        const isLocked = lockedAccessRights.value.includes(accessRight);
                        const included = !!baseLevel && getPermissionLevelNumber(permissionLevel.value) >= getPermissionLevelNumber(baseLevel);

                        let description: string | undefined = undefined;
                        if (!isLocked) {
                            if (included) {
                                description = ($t('%uR') + ' ' + getPermissionLevelName(baseLevel, props.resource.type));
                            } else {
                                description = (grantsCreatingEvents(accessRight) ? $t('Nieuwe activiteiten van dit type toevoegen') : AccessRightHelper.getDescription(accessRight)) || ($t('%uS') + ' ' + getPermissionLevelName(permissionLevel.value, props.resource.type));
                            }
                        }

                        return new ContextMenuItem({
                            selected: isLocked || included || accessRightsMap.get(accessRight)!.value,
                            name: grantsCreatingEvents(accessRight) ? $t('Activiteiten aanmaken') : AccessRightHelper.getName(accessRight),
                            disabled: isLocked || included,
                            description,
                            action: () => {
                                accessRightsMap.get(accessRight)!.value = !accessRightsMap.get(accessRight)!.value;
                            },
                        });
                    }),
                ]
            : []),
    ]);

    await contextMenu.show({
        button: event.currentTarget as HTMLElement,
        xPlacement: 'left',
        yPlacement: 'bottom',
    });
};
</script>
