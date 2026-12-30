<template>
    <STTitle :level="2">
        <span class="statistics-title">
            <STButton v-if="selectable" variant="plain" data-testid="statistics-category" @click="emit('select')">
                {{ title }}
                <template #suffix>
                    <STIcon name="arrow-right-small" size="small" class="arrow" />
                </template>
            </STButton>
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
    /** Next to the title, such as an STProgressPercentage. */
    default?(): any;
}>();

const emit = defineEmits<{ clear: []; select: [] }>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.statistics-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
}

.arrow {
    color: $color-gray-1;
}
</style>
