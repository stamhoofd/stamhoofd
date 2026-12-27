<template>
    <svg v-if="icon" class="st-svg-icon" xmlns="http://www.w3.org/2000/svg" :viewBox="icon.viewBox" v-bind="icon.attributes" aria-hidden="true">
        <component :is="shape" v-for="(shape, index) of shapes" :key="index" />
    </svg>
</template>

<script setup lang="ts">
import type { VNode } from 'vue';
import { computed, h } from 'vue';
import type { SvgShape } from './parseSvgIcon.ts';
import { parseSvgIcon } from './parseSvgIcon.ts';

const props = defineProps<{
    /**
     * Markup of an svg icon. All its shapes get the color of the text. Safe for an svg of a user: only shapes are drawn,
     * see `parseSvgIcon()`. Nothing shows for an svg without shapes.
     */
    svg: string;
}>();

const icon = computed(() => parseSvgIcon(props.svg));
const shapes = computed(() => icon.value?.shapes.map(draw) ?? []);

function draw(shape: SvgShape): VNode {
    return h(shape.tag, shape.attributes, shape.children.map(draw));
}
</script>

<style scoped>
.st-svg-icon {
    display: block;
    width: 100%;
    height: 100%;
}
</style>
