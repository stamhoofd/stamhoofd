<template>
    <div class="product-description-box" :class="{ limited }">
        <!-- A link in the hidden part can receive focus with the keyboard -->
        <div ref="visiblePart" class="visible-part" :style="{ maxHeight: limited ? maxHeight + 'px' : undefined }" @focusin="limited && emit('expand')">
            <div v-if="description.html" class="product-description style-wysiwyg gray" v-rich-text-html="description.html" />
            <!-- Descriptions from before rich text only have a text -->
            <div v-else class="product-description style-wysiwyg gray plain-text">
                <p v-text="description.text" />
            </div>
        </div>
        <STButton v-if="limited" class="expand-button" variant="outline" size="medium" data-testid="expand-description-button" @click="expand">
            {{ $t('%GZ') }}
            <template #suffix>
                <STIcon name="arrow-down" size="medium" />
            </template>
        </STButton>
    </div>
</template>

<script lang="ts" setup>
import { RichTextHtmlDirective as vRichTextHtml } from '#directives/RichTextHtmlDirective.ts';
import type { RichText } from '@stamhoofd/structures';
import type { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { computed, nextTick, useTemplateRef } from 'vue';

const props = withDefaults(defineProps<{
    description: RichText | TranslatedRichText;
    /**
     * In pixels: cuts off the rest of the description, with a button to read all of it (see useDescriptionLimit)
     */
    maxHeight?: number | null;
}>(), {
    maxHeight: null,
});

const emit = defineEmits<{
    /** The visitor wants to read the whole description */
    expand: [];
}>();

const limited = computed(() => props.maxHeight !== null);
const visiblePart = useTemplateRef<HTMLElement>('visiblePart');

async function expand(event: MouseEvent) {
    emit('expand');
    if (event.detail > 0 || !visiblePart.value) {
        return;
    }
    // Clicked with the keyboard: the button is gone, so continue from the description instead of from the start of the page
    await nextTick();
    visiblePart.value.tabIndex = -1;
    visiblePart.value.focus({ preventScroll: true });
}

defineExpose({
    visiblePart,
});
</script>

<style lang="scss">
.product-description-box {
    position: relative;

    > .visible-part:focus {
        outline: none;
    }

    &.limited > .visible-part {
        overflow: hidden;
        // A mask fades to any background, also in dark mode
        -webkit-mask-image: linear-gradient(to top, transparent 30px, #000 min(180px, 65%));
        mask-image: linear-gradient(to top, transparent 30px, #000 min(180px, 65%));
    }

    > .expand-button {
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        // Not centered with a transform: the pressed state of a button replaces it, so the button would move away
        margin: 0 auto;
        width: fit-content;
    }
}

.product-description {
    &.plain-text {
        white-space: pre-wrap;
    }

    // The editor can leave an empty paragraph at the end, e.g. after a title
    > p:last-child:empty {
        display: none;
    }
}
</style>
