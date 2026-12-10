<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" @save="save">
        <h1>{{ title }}</h1>
        <p v-if="description">
            {{ description }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <div v-for="{title: groupTitle, roles: groupRoles} in groupedResponsibilites" :key="groupTitle" class="container">
            <hr>
            <h2>{{ groupTitle }}</h2>

            <STList>
                <ResourcePermissionRow v-for="{role, inheritedRole, patch} in groupRoles" :key="role.id" :role="role" :inherited-roles="inheritedRole ? [inheritedRole] : []" :resource="resource" :configurable-access-rights="configurableAccessRights" type="role" @patch:role="patch" />
            </STList>
        </div>

        <hr>
        <h2>{{ adminRolesTitle }}</h2>
        <p>{{ resourceAdminRolesDescription }}</p>

        <p v-if="roles.length === 0" class="info-box">
            {{ $t('%Yx') }}
        </p>

        <STList>
            <ResourcePermissionRow v-for="role in roles" :key="role.id" :role="role" :resource="resource" :configurable-access-rights="configurableAccessRights" type="role" @patch:role="addPatch" />
        </STList>
    </SaveView>
</template>

<script setup lang="ts">
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { usePop } from '@stamhoofd/browser-navigation';
import type { AccessRight } from '@stamhoofd/types/AccessRight';
import type { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import type { PermissionRoleDetailed, PermissionRoleForResponsibility } from '@stamhoofd/structures';
import { MemberResponsibility } from '@stamhoofd/structures';
import { Group } from '@stamhoofd/structures/Group.js';
import { computed } from 'vue';
import { useOrganization } from '#hooks/useOrganization.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import ResourcePermissionRow from './components/ResourcePermissionRow.vue';
import { useAdminLabels } from './hooks/useAdminLabels';
import { usePatchRoles } from './hooks/useRoles';

withDefaults(
    defineProps<{
        title: string;
        description: string;
        resource: { id: string; name: string; type: PermissionsResourceType };
        configurableAccessRights?: AccessRight[] | null;
    }>(), {
        title: () => $t('%Ld'),
        description: '',
        configurableAccessRights: null,
    });

const { errors, hasChanges, patchRoles, roles, inheritedResponsibilityRoles, inheritedResponsibilitiesWithGroup, applicableResponsibilities, responsibilities, patchResponsibilities, patchInheritedResponsibilityRoles, createRolePatchArray, createResponsibilityPatchArray, createInheritedResponsibilityRolePatchArray, saving, save: rawSave } = usePatchRoles();
const pop = usePop();
const organization = useOrganization();
const { adminRolesTitle, resourceAdminRolesDescription } = useAdminLabels();

const addPatch = (role: AutoEncoderPatchType<PermissionRoleDetailed>) => {
    const arr = createRolePatchArray();
    arr.addPatch(role);
    patchRoles(arr);
};

const groupedResponsibilites = computed(() => {
    const groupedPlatformResponsibilities: {
        role: PermissionRoleForResponsibility;
        inheritedRole: PermissionRoleDetailed | null;
        patch: (patch: AutoEncoderPatchType<PermissionRoleForResponsibility>) => void;
    }[] = [];

    const groupedOrganizationResponsibilities: {
        role: PermissionRoleForResponsibility;
        inheritedRole: PermissionRoleDetailed | null;
        patch: (patch: AutoEncoderPatchType<PermissionRoleForResponsibility>) => void;
    }[] = [];

    for (const { responsibility, group, role } of inheritedResponsibilitiesWithGroup.value) {
        groupedPlatformResponsibilities.push({
            role: role ?? Group.createDefaultResponsibilityPermissions(group, responsibility),
            inheritedRole: responsibility.getPermissions(group?.id ?? null), // todo: also implement group level ones
            patch: (patch: AutoEncoderPatchType<PermissionRoleForResponsibility>) => patchInheritedResponsibilityRole(patch, responsibility.id, group?.id ?? null),
        });
    }

    for (const responsibility of applicableResponsibilities.value) {
        if (responsibility.defaultAgeGroupIds === null) {
            groupedOrganizationResponsibilities.push({
                role: responsibility.permissions ?? Group.createDefaultResponsibilityPermissions(null, responsibility),
                inheritedRole: null,
                patch: (patch: AutoEncoderPatchType<PermissionRoleForResponsibility>) => patchResponsibilityRole(patch, responsibility.id),
            });
            continue;
        }
    }

    // Merge non-empty groups
    const groups: { title: string; roles: typeof groupedPlatformResponsibilities }[] = [];

    if (groupedPlatformResponsibilities.length > 0) {
        groups.push({
            title: organization.value === null ? '' : $t('%uM'),
            roles: groupedPlatformResponsibilities,
        });
    }

    if (groupedOrganizationResponsibilities.length > 0) {
        groups.push({
            title: groupedPlatformResponsibilities.length > 0 ? $t('%109') : $t('%7D'),
            roles: groupedOrganizationResponsibilities,
        });
    }

    return groups;
});

function patchInheritedResponsibilityRole(patch: AutoEncoderPatchType<PermissionRoleForResponsibility>, responsibilityId: string, groupId: string | null) {
    const responsibility = inheritedResponsibilitiesWithGroup.value.find(r => r.responsibility.id === responsibilityId && (r.group?.id ?? null) === groupId);
    if (!responsibility) {
        throw new Error('Responsibility not found');
    }

    const inheritedRole = inheritedResponsibilityRoles.value.find(r => r.responsibilityId === responsibilityId && r.responsibilityGroupId === groupId);
    const arr = createInheritedResponsibilityRolePatchArray();

    if (!inheritedRole) {
        // Create a new one
        const role = Group.createDefaultResponsibilityPermissions(responsibility.group, responsibility.responsibility);
        const patched = role.patch(patch);
        arr.addPut(patched);
    } else {
        arr.addPatch(patch);
    }

    patchInheritedResponsibilityRoles(arr);
}

function patchResponsibilityRole(patch: AutoEncoderPatchType<PermissionRoleForResponsibility>, responsibilityId: string) {
    const responsibility = responsibilities.value.find(r => r.id === responsibilityId);
    if (!responsibility) {
        throw new Error('Responsibility not found');
    }

    const arr = createResponsibilityPatchArray();
    if (responsibility.permissions) {
        // Patch
        const p = MemberResponsibility.patch({
            id: responsibility.id,
            permissions: patch,
        });
        arr.addPatch(p);
    } else {
        // Create
        const p = MemberResponsibility.patch({
            id: responsibility.id,
            permissions: Group.createDefaultResponsibilityPermissions(null, responsibility).patch(patch),
        });
        arr.addPatch(p);
    }
    patchResponsibilities(arr);
}

const save = async () => {
    await rawSave(async () => {
        new Toast($t('%HA'), 'success green').show();
        await pop({ force: true });
    });
};
</script>
