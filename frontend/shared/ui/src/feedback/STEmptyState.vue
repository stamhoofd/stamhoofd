<template>
    <div class="st-empty-state">
        <div class="st-empty-state-icon">
            <STThumbnail :icon="icon" variant="gray" size="large" />
        </div>
        <h3 class="st-empty-state-title">
            {{ title }}
        </h3>
        <p v-if="description" class="st-empty-state-description">
            {{ description }}
        </p>
        <div v-if="$slots.actions" class="st-empty-state-actions">
            <slot name="actions" />
        </div>
    </div>
</template>

<script setup lang="ts">
import STThumbnail from '../typography/STThumbnail.vue';

/**
 * Explains an empty list and offers the action that fills it.
 * Has no frame of its own: wrap it in an STCard where a card fits.
 */
withDefaults(defineProps<{
    /** Icon name from the Stamhoofd icon set, for what the list will contain. */
    icon: string;
    /** Translated statement that the list is empty. */
    title: string;
    /** Translated explanation of what to add, or why the list is empty. */
    description?: string;
}>(), {
    description: '',
});

defineSlots<{
    /** The STButton that fills the list. Several buttons wrap. */
    actions?(): any;
}>();
</script>

<style lang="scss" scoped>
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.st-empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 5px;
    padding: 15px 0;
}

.st-empty-state-icon {
    display: flex;
    margin-bottom: 5px;
}

.st-empty-state-title {
    @extend %style-title-list;
}

.st-empty-state-description {
    @extend %style-description-small;
    max-width: 420px;
}

.st-empty-state-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
    padding-top: 5px;
}
</style>
