<template>
    <span class="input-icon-container right icon arrow-down-small gray" :data-size="size" :data-width="width">
        <template v-if="options">
            <button
                ref="trigger"
                type="button"
                class="input trigger"
                aria-haspopup="dialog"
                :aria-expanded="open"
                :aria-label="[label, selected?.label ?? placeholder].filter(Boolean).join(': ') || undefined"
                :name="name"
                :disabled="disabled"
                :data-testid="dataTestid"
                @click="open = true"
                @blur="emit('blur', $event)"
                @focus="emit('focus', $event)"
            >
                <STIcon v-if="selected?.icon" :name="selected.icon" :variant="selected.iconVariant" size="small" />
                <span class="trigger-label" :class="{ placeholder: !selected }">{{ selected?.label ?? placeholder }}</span>
            </button>
            <!-- In the body, so a click in the menu does not reach a label or list row around the dropdown -->
            <Teleport to="body">
                <STSheet v-if="open" v-model:open="open" variant="menu" height="content" align="start" :anchor="trigger" :title="label ?? closeLabel" :close-label="closeLabel" @keydown.esc.stop.prevent="open = false">
                    <STMenu disable-pop :label="label" @submit="open = false">
                        <template v-for="(option, index) of options" :key="index">
                            <hr v-if="phone && index > 0" class="divider" :data-icon="option.icon ? '' : undefined" aria-hidden="true">
                            <STMenuItem :label="option.label" :description="option.description" check="checkmark" :checked="option.value === model" @click="choose(option)">
                                <template v-if="option.icon" #left>
                                    <STIcon :name="option.icon" :variant="option.iconVariant" size="small" />
                                </template>
                            </STMenuItem>
                        </template>
                    </STMenu>
                </STSheet>
            </Teleport>
        </template>
        <select v-else v-model="mappedValue" class="input" :autocomplete="autocomplete" :name="name" :disabled="disabled" :aria-label="label" :data-testid="dataTestid" @blur="emit('blur', $event)" @focus="emit('focus', $event)">
            <slot />
        </select>
    </span>
</template>

<script lang="ts" setup>
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, ref, useTemplateRef } from 'vue';
import STMenu from '../overlays/STMenu.vue';
import STMenuItem from '../overlays/STMenuItem.vue';
import STSheet from '../overlays/STSheet.vue';
import STIcon from '../typography/STIcon.vue';
import type { DropdownOption } from './DropdownOption.ts';

const model = defineModel<any>();

const props = withDefaults(defineProps<{
    autocomplete?: string;
    name?: string;
    disabled?: boolean;
    /** Accessible name for a dropdown without a visible label, such as in the right slot of a list item. */
    label?: string;
    /**
     * small (28 px) and large (40 px) have the height of medium and large filter pills, for a choice between pills.
     * Use small in the right slot of a list row. medium is the height of other inputs. Phones keep a 16 px font so iOS does not zoom.
     */
    size?: 'small' | 'medium' | 'large';
    /** full fills the width of the container, also in a flex row. default keeps the current width. */
    width?: 'default' | 'full';
    dataTestid?: string;
    /**
     * Options with a description or icon, instead of option elements in the slot. They open in a menu below the dropdown,
     * and in a bottom sheet on phones. `autocomplete` has no effect then.
     */
    options?: DropdownOption[];
    /** Text while the value is none of the `options`. */
    placeholder?: string;
}>(), {
    autocomplete: undefined,
    name: undefined,
    disabled: false,
    label: undefined,
    size: 'medium',
    width: 'default',
    dataTestid: undefined,
    options: undefined,
    placeholder: undefined,
});

const emit = defineEmits<{
    (e: 'blur', event: Event): void;
    (e: 'focus', event: Event): void;
}>();

const mappedValue = model;

const $t = useTranslate();
const closeLabel = $t('%9b');
const phone = useIsPhone();
const trigger = useTemplateRef('trigger');
const open = ref(false);
const selected = computed(() => props.options?.find(option => option.value === model.value));

function choose(option: DropdownOption) {
    model.value = option.value;
    open.value = false;
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.input-icon-container {
    &[data-width='full'] {
        width: 100%;
    }

    // The height of .input in @stamhoofd/scss/components/inputs.scss uses --input-height
    &[data-size='small'] {
        --input-height: 28px;

        &::before {
            right: 6px;
        }

        > .input {
            padding: 0 26px 0 10px;
            line-height: normal;
        }
    }

    &[data-size='large'] {
        --input-height: 40px;

        > .input {
            padding: 0 35px 0 12px;
            line-height: normal;
        }
    }

    > .trigger {
        display: flex;
        align-items: center;
        gap: 6px;
        padding-right: 35px;
        cursor: pointer;
        touch-action: manipulation;

        &:disabled {
            cursor: not-allowed;
        }
    }

    .trigger-label {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;

        &.placeholder {
            color: $color-gray-5;
        }
    }
}

.divider {
    height: $border-width-thin;
    margin: 0 8px;
    border: 0;
    background: $color-border-lighter;

    // Starts at the label of an STMenuItem, after its padding, the small icon and the gap on touch screens
    &[data-icon] {
        margin-left: 36px;
    }
}
</style>
