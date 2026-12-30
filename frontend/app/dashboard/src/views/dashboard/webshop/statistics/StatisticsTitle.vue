<template>
    <STTitle :level="2">
        <span class="statistics-title">
            <button v-if="selectable" type="button" class="name" data-testid="statistics-category" @click="emit('select')">
                {{ title }}
                <STIcon name="arrow-right-small" size="small" />
            </button>
            <template v-else>
                {{ title }}
            </template>
            <STButton v-if="filtered" variant="icon" icon="canceled" icon-variant="secondary" size="tiny" :label="$t('%aFY')" data-testid="statistics-clear" @click="emit('clear')" />
            <slot />
        </span>
    </STTitle>
</template>

<script lang="ts" setup>
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';

/** The title of a list, with a button to show everything again when something in the list was chosen. */
defineProps<{
    title: string;
    filtered?: boolean;
    /** The title chooses everything in the list. */
    selectable?: boolean;
}>();

defineSlots<{
    /** Next to the title, such as a StatisticsRing. */
    default?(): any;
}>();

const emit = defineEmits<{ clear: []; select: [] }>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles' as *;

.statistics-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
}

// Changes the filter
.name {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    max-width: 100%;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;

    > .icon {
        color: $color-gray-1;
    }

    @media (hover: hover) {
        &:hover {
            opacity: 0.6;
        }
    }

    &:active {
        opacity: 0.4;
    }

    &:focus-visible {
        @include focus-outline;
    }
}
</style>
