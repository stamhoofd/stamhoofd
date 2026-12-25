<template>
    <STCopyable ref="copyable" :value="value" :show-icon="showIcon" @copy="onCopy">
        <slot />
    </STCopyable>
</template>

<script setup lang="ts">
import { showCopiedTooltip } from '#directives/Copyable.ts';
import STCopyable from '@stamhoofd/ui/typography/STCopyable.vue';
import type { ComponentPublicInstance } from 'vue';
import { useTemplateRef } from 'vue';

/** STCopyable that also shows the tooltip of `v-copyable` after copying. */
defineOptions({ name: 'Copyable' });

defineProps<{
    /** Text that is copied. Defaults to the visible text, with its line breaks. */
    value?: string | null;
    /** Shows an icon after the text: always on a touch screen, and while hovering or focusing with a mouse. */
    showIcon?: boolean;
}>();

const emit = defineEmits<{
    /** The text is on the clipboard. */
    copy: [text: string];
}>();

defineSlots<{
    /** The visible text. */
    default(): any;
}>();

const copyable = useTemplateRef<ComponentPublicInstance>('copyable');

function onCopy(text: string) {
    if (copyable.value?.$el instanceof HTMLElement) {
        showCopiedTooltip(copyable.value.$el);
    }
    emit('copy', text);
}
</script>
