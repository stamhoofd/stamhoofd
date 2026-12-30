<template>
    <STDropdownButton :icon="icon" :text="iconOnly ? undefined : shownText" :label="[label, iconOnly ? selected?.label : shownText].filter(Boolean).join(': ')" :disabled="disabled" :loading="loading" @click="open" />
</template>

<script setup lang="ts" generic="T extends string">
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { usePositionableSheet } from '@stamhoofd/components/tables/usePositionableSheet';
import STDropdownButton from '@stamhoofd/ui/actions/STDropdownButton.vue';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import { computed } from 'vue';
import type { StatisticsChoice } from './StatisticsChoice';
import StatisticsMenu from './StatisticsMenu.vue';

/** An STDropdownButton that opens a menu with the options. */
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
const shownText = computed(() => props.text ?? selected.value?.label);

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
