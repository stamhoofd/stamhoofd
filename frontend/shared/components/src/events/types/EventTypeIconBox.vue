<template>
    <STInputBox :title="$t('Icoon')" :error-box="null">
        <EventTypeThumbnail class="thumbnail" :type="type" icon-size="large" />
    </STInputBox>
</template>

<script setup lang="ts">
import STInputBox from '#inputs/STInputBox.vue';
import EventTypeThumbnail from './EventTypeThumbnail.vue';

defineProps<{
    type: { icon: string | null; color: string | null };
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.thumbnail {
    // As high as the input for the name beside it, like the profile picture beside a name
    --block-width: #{$input-height};
}
</style>
