<template>
    <STSteps class="checkout-progress" :titles="titles" :current="current" :can-continue="canContinue" :hide-steps="hideSteps" data-testid="checkout-progress" @select="emit('select', $event)">
        <template v-if="logo" #left>
            <ImageComponent class="logo" :image="logo.logo" :image-dark="logo.logoDark" data-testid="checkout-progress-logo" />
        </template>
    </STSteps>
</template>

<script lang="ts" setup>
import ImageComponent from '@stamhoofd/components/views/ImageComponent.vue';
import type { Image } from '@stamhoofd/structures';
import STSteps from '@stamhoofd/ui/navigation/STSteps.vue';

defineProps<{
    titles: string[];
    /** Index of the current step in titles */
    current: number;
    /** Whether the next step can be clicked */
    canContinue: boolean;
    logo?: { logo: Image; logoDark: Image | null } | null;
    /** Fades out the steps and the progress bar, the logo stays visible */
    hideSteps?: boolean;
}>();

const emit = defineEmits<{
    /** A previous step or the next step was clicked */
    select: [index: number];
}>();
</script>

<style lang="scss" scoped>
.logo {
    width: 28px;
    height: 28px;
}
</style>
