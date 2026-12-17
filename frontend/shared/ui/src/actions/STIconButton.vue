<template>
    <button type="button" class="button icon" :class="icon" :aria-label="label" :disabled="disabled" @click="$emit('click', $event)" />
</template>

<script setup lang="ts">
defineProps<{
    /** Decorative glyph from the Stamhoofd icon set. */
    icon: string;
    /** Translated accessible name for the action. */
    label: string;
    disabled?: boolean;
}>();

defineEmits<{ click: [event: MouseEvent] }>();
</script>
