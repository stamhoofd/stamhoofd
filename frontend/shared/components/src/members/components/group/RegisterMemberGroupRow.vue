<template>
    <STListItem :selectable="true">
        <template #left>
            <RegistrationGroupThumbnail :group="group" :badge="willChangeToWaitingList ? { icon: 'clock' } : undefined" />
        </template>

        <h4 class="style-title-list ">
            {{ group.settings.name }}
        </h4>

        <p class="tags-without-background">
            <GroupTag :group="group" />
        </p>

        <p v-if="group.settings.whoShort" class="style-description-small">
            {{ group.settings.whoShort }}
        </p>

        <p v-if="group.settings.description" class="style-description-small style-limit-lines">
            {{ group.settings.description.trim() }}
        </p>

        <template #right>
            <span v-if="validationWarning" v-tooltip="validationWarning" class="icon tiny warning yellow" />
            <span class="icon arrow-right-small gray" />
        </template>
    </STListItem>
</template>

<script setup lang="ts">
import type { Group, Organization, PlatformMember } from '@stamhoofd/structures';
import { RegisterItem } from '@stamhoofd/structures';
import { computed } from 'vue';
import RegistrationGroupThumbnail from '#thumbnails/RegistrationGroupThumbnail.vue';
import GroupTag from '#auth/components/GroupTag.vue';

const props = defineProps<{
    group: Group;
    member: PlatformMember;
    organization: Organization;
}>();

const willChangeToWaitingList = computed(() => {
    return !props.member.canRegister(props.group, props.organization) && props.member.canRegisterForWaitingList(props.group, props.organization);
});

const item = RegisterItem.defaultFor(props.member, props.group, props.organization);

const validationWarning = computed(() => {
    if (item.validationError) {
        return null;
    }

    if (item.validationWarning) {
        return item.validationWarning;
    }

    return null;
});
</script>
