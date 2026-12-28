<template>
    <span class="input-icon-container right icon arrow-down-small gray st-icon-picker">
        <button
            :id="id"
            ref="trigger"
            type="button"
            class="input trigger"
            aria-haspopup="dialog"
            :aria-expanded="open"
            :aria-label="accessibleName"
            :disabled="disabled"
            :data-testid="dataTestid"
            @click="show"
        >
            <span class="thumbnail" :data-inherited="shownIcon && inherited ? '' : undefined">
                <STThumbnail v-if="shownIcon" v-bind="getPickedIconProps(shownIcon)" :color="color ?? placeholderColor" size="large" :loading="loading" />
                <STThumbnail v-else icon="image" variant="gray" size="large" :loading="loading" />
            </span>
        </button>
    </span>
</template>

<script setup lang="ts">
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, ref, useTemplateRef } from 'vue';
import { usePositionableSheet } from '../overlays/usePositionableSheet.ts';
import STThumbnail from '../typography/STThumbnail.vue';
import { getPickerIcons } from './getPickerIcons.ts';
import type { PickedIcon, SvgIconOption } from './PickedIcon.ts';
import { getPickedIconProps } from './PickedIcon.ts';
import STIconPickerMenu from './STIconPickerMenu.vue';

const props = withDefaults(defineProps<{
    /** Accessible name, and the title of the bottom sheet on a phone. Defaults to “Icoon”. */
    label?: string;
    /** Goes to the button, so the label of an `STInputBox` belongs to it. Also pass `label`, so screen readers read the chosen icon too. */
    id?: string;
    /** Adds a button that clears the icon and the color, so both models become null. */
    optional?: boolean;
    /**
     * The icon that applies while none is chosen, such as the one of a category. Shows lighter until the user chooses an
     * icon or a color. Also pass `optional`, so users can go back to it.
     */
    placeholder?: PickedIcon | null;
    /** Hex color (#rrggbb) that applies while none is chosen, also for a chosen icon. */
    placeholderColor?: string | null;
    disabled?: boolean;
    /** Shows a spinner over the icon, such as while the image of the `upload` event is uploading. */
    loading?: boolean;
    /**
     * Loads the icons of another icon set. Called the first time a user searches, so they are not in memory before that.
     * They show below the results of the Stamhoofd icon set. Choosing one sets the model to its svg.
     */
    loadMoreIcons?: () => Promise<SvgIconOption[]>;
    dataTestid?: string;
}>(), {
    label: undefined,
    id: undefined,
    optional: false,
    placeholder: null,
    placeholderColor: null,
    disabled: false,
    loading: false,
    loadMoreIcons: undefined,
    dataTestid: undefined,
});

/** The chosen icon, or null to start without one. Draw it elsewhere with `getPickedIconProps()`. */
const model = defineModel<PickedIcon | null>({ default: null });
/** Hex color (#rrggbb) of the icon. An image keeps its own colors. */
const color = defineModel<string | null>('color', { default: null });

const emit = defineEmits<{
    /** The user chose an own image that is no svg. Upload it and set the model to `{ src }`. An svg goes to the model right away. */
    upload: [file: File];
}>();

const $t = useTranslate();
const shownIcon = computed(() => model.value ?? props.placeholder);
/** Nothing is chosen, so only the placeholder shows. */
const inherited = computed(() => model.value === null && color.value === null);

const visibleLabel = computed(() => props.label ?? $t('Icoon'));
/** The label with the chosen icon, like an STDropdown. Without a label, the one of a surrounding input box names the button. */
const accessibleName = computed(() => {
    if (props.id && !props.label) {
        return undefined;
    }
    const icon = shownIcon.value;
    const name = icon && ('icon' in icon ? getPickerIcons($t).find(option => option.name === icon.icon)?.label : $t('Ander icoon'));
    return [visibleLabel.value, name && !model.value ? $t('{icon} (standaard)', { icon: name }) : name].filter(Boolean).join(': ');
});
const { presentPositionableSheet } = usePositionableSheet();
const trigger = useTemplateRef('trigger');
const open = ref(false);

async function show(event: MouseEvent) {
    if (open.value) {
        return;
    }
    // Safari doesn't focus a button when it is clicked. The sheet gives the focus back when it closes.
    trigger.value?.focus();
    // Not loaded asynchronously: the menu is small and opens without waiting
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    const root = new ComponentWithProperties(STIconPickerMenu, {
        label: visibleLabel.value,
        getIcon: () => model.value,
        getColor: () => color.value,
        optional: props.optional,
        placeholder: props.placeholder,
        placeholderColor: props.placeholderColor,
        loadMoreIcons: props.loadMoreIcons,
        chooseHandler: (icon: PickedIcon | null) => {
            model.value = icon;
        },
        colorHandler: (value: string | null) => {
            color.value = value;
        },
        uploadHandler: (file: File) => {
            emit('upload', file);
        },
    });
    const menu = new ComponentWithProperties(NavigationController, {
        root,
        onVnodeBeforeMount: () => {
            open.value = true;
        },
        onVnodeUnmounted: () => {
            open.value = false;
        },
    });
    await presentPositionableSheet(event, { components: [menu] }, { width: 360, padding: 6, align: 'start', minimumHeight: 380 });
}
</script>

<style lang="scss" scoped>
// Not as wide as the form: the arrow stands next to the icon
.st-icon-picker {
    display: block;
    width: 66px;
}

.trigger {
    // The size of the thumbnail
    --block-width: 26px;

    display: flex;
    align-items: center;
    padding: 0 30px 0 8px;
    cursor: pointer;
    touch-action: manipulation;

    &:disabled {
        cursor: not-allowed;
    }

    > .thumbnail {
        display: flex;

        &[data-inherited] {
            opacity: 0.6;
        }
    }
}
</style>
