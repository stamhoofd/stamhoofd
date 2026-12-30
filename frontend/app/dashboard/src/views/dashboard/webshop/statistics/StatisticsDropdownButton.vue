<template>
    <STButton variant="text" :icon="icon" :disabled="disabled" :label="[label, selected?.label ?? text].filter(Boolean).join(': ')" aria-haspopup="listbox" @click="open">
        <template v-if="!iconOnly" #default>
            {{ text ?? selected?.label }}
        </template>
        <template #suffix>
            <span class="suffix" :data-after-icon="iconOnly ? '' : undefined" :data-loading="loading ? '' : undefined">
                <STSpinner v-if="loading" size="small" />
                <STIcon v-else name="arrow-down-small" size="small" />
            </span>
        </template>
    </STButton>
</template>

<script setup lang="ts" generic="T extends string">
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { usePositionableSheet } from '@stamhoofd/components/tables/usePositionableSheet';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STSpinner from '@stamhoofd/ui/feedback/STSpinner.vue';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { computed } from 'vue';
import type { StatisticsChoice } from './StatisticsChoice';
import StatisticsMenu from './StatisticsMenu.vue';

/** A choice as a text button like STFilterButton, which opens a menu with the options. */
const model = defineModel<T>({ required: true });

const props = withDefaults(defineProps<{
    options: DropdownOption<T>[];
    /** Name of the choice, for screen readers and above the options on a phone. */
    label: string;
    /** Replaces the name of the chosen option. */
    text?: string;
    icon?: string;
    /** Only shows the icon and the arrow. The menu then starts with the label, because the button does not say what it is for. */
    iconOnly?: boolean;
    disabled?: boolean;
    /** Shows a spinner after the text. The button keeps working, to choose something else. */
    loading?: boolean;
    /** Shows a search field above the options. */
    searchable?: boolean;
    toggle?: StatisticsChoice['toggle'];
    range?: StatisticsChoice['range'];
    /** Another choice below the options, which opens in the same menu. */
    next?: StatisticsChoice;
}>(), {
    text: undefined,
    icon: undefined,
    next: undefined,
    toggle: undefined,
    range: undefined,
});

const { presentPositionableSheet } = usePositionableSheet();
const selected = computed(() => props.options.find(option => option.value === model.value));

// Not loaded asynchronously: the menu is small and opens without waiting
// eslint-disable-next-line stamhoofd/async-component-with-properties
const getMenu = (properties: InstanceType<typeof StatisticsMenu>['$props']) => new ComponentWithProperties(StatisticsMenu, properties);

async function open(event: MouseEvent) {
    const next = props.next;
    const menu = getMenu({
        choice: {
            label: props.label,
            options: props.options,
            selected: model.value,
            choose: (value) => {
                model.value = value as T;
            },
            searchable: props.searchable,
            toggle: props.toggle,
            range: props.range,
        },
        showTitle: props.iconOnly,
        next: next && {
            choice: next,
            description: next.options.find(option => option.value === next.selected)?.label,
            getComponent: () => getMenu({ choice: next }),
        },
    });
    await presentPositionableSheet(event, { components: [menu] }, { width: 280, padding: 6, align: 'end' });
}
</script>

<style lang="scss" scoped>
.suffix {
    display: flex;
    align-items: center;
    height: 100%;
    // The arrow is smaller than its icon
    margin: 0 -5px 0 1px;

    // The icon keeps the margin it has before a text
    &[data-after-icon] {
        margin-left: -7px;
    }

    // The spinner has no space around it like the arrow. Takes as much room as the arrow, so the buttons do not move when it is loaded
    &[data-loading] {
        --st-spinner-color: currentColor;
        margin: 0 -3px 0 5px;
    }
}
</style>
