<template>
    <STListItem :selectable="true" class="right-stack">
        <template v-if="hasIcons" #left>
            <EventTypeThumbnail :type="type" />
        </template>
        <h2 class="style-title-list">
            {{ type.name }}
        </h2>
        <p class="style-description-small">
            {{ type.description }}
        </p>

        <p v-if="type.maximum !== null" class="style-description-small">
            {{ $t('%6W', { aantal: type.maximum.toFixed() }) }}
        </p>

        <template #right>
            <span class="button icon drag gray" @click.stop @contextmenu.stop />
            <span class="icon arrow-right-small gray" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import EventTypeThumbnail from '@stamhoofd/components/events/types/EventTypeThumbnail.vue';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import type { PlatformEventType } from '@stamhoofd/structures';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';

defineProps<{
    type: PlatformEventType;
}>();

const hasIcons = useFeatureFlag()(attendanceFeatureFlag);
</script>
