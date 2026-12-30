<template>
    <STListItem v-long-press="(e: any) => showContextMenu()" :selectable="true" class="right-stack" @contextmenu.prevent="showContextMenu">
        <template #left>
            <span v-if="mergedRole.isEmpty" class="icon layered" v-tooltip="$t('%f3')">
                <span class="icon user-blocked-layer-1" />
                <span class="icon user-blocked-layer-2 red" />
            </span>
            <span v-else-if="mergedRole.hasAccess(PermissionLevel.Full)" class="icon layered">
                <span class="icon user-admin-layer-1" />
                <span class="icon user-admin-layer-2 yellow" />
            </span>
            <span v-else class="icon user" />
        </template>

        <h2 class="style-title-list">
            {{ responsibility.name }}
        </h2>

        <p v-if="responsibility.organizationTagIds !== null" class="style-description">
            {{ $t('%jZ', {organization: organizationTagIdsDescription}) }}
        </p>

        <p v-if="defaultAgeGroupIdsDescription" class="style-description">
            {{ defaultAgeGroupIdsDescription }}
        </p>

        <p v-if="responsibility.description" class="style-description">
            {{ responsibility.description }}
        </p>

        <p v-if="responsibility.minimumMembers" class="style-description">
            {{ $t('%ja', {min: responsibility.minimumMembers.toString()}) }}
        </p>

        <p v-if="responsibility.maximumMembers" class="style-description">
            {{ $t('%1C', {max: responsibility.maximumMembers.toString()}) }}
        </p>
        <p class="style-description-small">
            {{ $t('%fW') }}: {{ capitalizeFirstLetter(roleDescription) }}
        </p>

        <template #right>
            <JudicialRecordIcon :minimum-age="judicialRecordMinimumAge" />
            <span class="button icon drag gray" @click.stop @contextmenu.stop />
            <span class="icon arrow-right-small gray" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import type { MemberResponsibility } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { LoadedPermissions } from '@stamhoofd/structures';
import { computed } from 'vue';
import JudicialRecordIcon from './JudicialRecordIcon.vue';

const props = defineProps<{
    responsibility: MemberResponsibility;
}>();
const platform = usePlatform();
const organization = useOrganization();

/** On a platform only platform responsibilities ask for an extract, so an age on one the organization defined itself means nothing. */
const judicialRecordMinimumAge = computed(() => organization.value && STAMHOOFD.userMode === 'platform' ? null : props.responsibility.judicialRecordMinimumAge);

function showContextMenu() {
    // todo
}

const organizationTagIdsDescription = computed(() => {
    if (props.responsibility.organizationTagIds === null) {
        return '';
    }
    return props.responsibility.organizationTagIds.map(id => platform.value.config.tags.find(t => t.id === id)?.name ?? '?').join(', ');
});

const defaultAgeGroupIdsDescription = computed(() => {
    if (props.responsibility.defaultAgeGroupIds === null) {
        return '';
    }
    return $t('%124');
});

const mergedRole = computed(() => {
    return LoadedPermissions.fromResponsibility(props.responsibility, props.responsibility.defaultAgeGroupIds !== null ? 'add-fake-group' : null, []);
});

const roleDescription = computed(() => {
    return mergedRole.value.getDescription();
});

</script>
