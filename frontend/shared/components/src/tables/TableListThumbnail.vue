<template>
    <STThumbnail v-tooltip="label" :class="{ labelled: label }" :role="label ? 'img' : undefined" :aria-label="label" />
</template>

<script lang="ts" setup>
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

/** An STThumbnail in a list row with a tooltip, for a picture that says something the text does not. */
defineProps<{ label?: string }>();
</script>

<style scoped lang="scss">
// Above the button of the row, for the tooltip. STTableRow passes a click on.
.labelled {
    position: relative;
    z-index: 1;
    cursor: pointer;
}
</style>
