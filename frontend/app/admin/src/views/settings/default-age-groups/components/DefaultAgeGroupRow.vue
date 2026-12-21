<template>
    <STListItem v-long-press="() => showContextMenu()" :selectable="true" class="right-stack" @contextmenu.prevent="showContextMenu">
        <template v-if="group.squarePhoto" #left>
            <STThumbnail size="large" :src="group.squarePhoto.getPathForSize(36, 36)" />
        </template>

        <h2 class="style-title-list">
            {{ group.name }}
        </h2>

        <p v-if="group.description" class="style-description">
            {{ group.description }}
        </p>

        <p v-if="group.minAge && group.maxAge" class="style-description">
            {{ group.minAge }} - {{ group.maxAge }} {{ $t('%Hp') }}
        </p>

        <p v-if="!group.defaultMembershipTypeId" class="style-description">
            {{ $t('%9R') }}
        </p>

        <p v-if="group.minimumRequiredMembers" class="style-description">
            {{ $t('%2L') }} {{ Formatter.pluralText(group.minimumRequiredMembers, 'lid', 'leden') }}
        </p>

        <template #right>
            <span class="button icon drag gray" @click.stop @contextmenu.stop />
            <span class="icon arrow-right-small gray" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import type { DefaultAgeGroup } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { Formatter } from '@stamhoofd/utility';

defineProps<{
    group: DefaultAgeGroup;
}>();

function showContextMenu() {
    // todo
}

</script>
