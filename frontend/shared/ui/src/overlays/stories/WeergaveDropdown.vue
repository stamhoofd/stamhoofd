<template>
    <div class="weergave-dropdown">
        <span>{{ label }}</span>
        <STDropdown v-bind="$attrs" v-model="value" :label="label" width="full">
            <slot />
        </STDropdown>
    </div>
</template>

<script lang="ts" setup>
import STDropdown from '#inputs/STDropdown.vue';

defineOptions({ inheritAttrs: false });
defineProps<{ label: string }>();
const value = defineModel<string>({ required: true });
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.weergave-dropdown {
    min-width: 0;

    > span {
        display: block;
        font-size: 14px;
        font-weight: 600;
        line-height: 20px;
        margin-bottom: 6px;
    }

    :deep(select.input) {
        text-overflow: ellipsis;

        @media (max-width: 550px) {
            padding-inline: 8px 26px;
        }

        &:disabled {
            background: $color-background-shade;
            color: $color-gray-1;
        }
    }
}
</style>
