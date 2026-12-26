<template>
    <div v-if="description.html" class="product-description style-wysiwyg gray" v-rich-text-html="description.html" />
    <!-- Descriptions from before rich text only have a text -->
    <div v-else class="product-description style-wysiwyg gray plain-text">
        <p v-text="description.text" />
    </div>
</template>

<script lang="ts" setup>
import { RichTextHtmlDirective as vRichTextHtml } from '#directives/RichTextHtmlDirective.ts';
import type { RichText } from '@stamhoofd/structures';

defineProps<{
    description: RichText;
}>();
</script>

<style lang="scss">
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
