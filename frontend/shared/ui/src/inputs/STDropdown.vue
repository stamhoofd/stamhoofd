<template>
    <span v-if="variant === 'pill'" class="st-dropdown-pill" :data-size="size" :data-disabled="disabled ? '' : undefined">
        <span class="pill-text" aria-hidden="true">{{ selectedText }}</span>
        <STIcon class="pill-icon" name="arrow-down-small" />
        <select :id="id" ref="select" v-model="mappedValue" class="pill-select" :autocomplete="autocomplete" :name="name" :disabled="disabled" :aria-label="label" :data-testid="dataTestid" @change="onPillChange" @blur="emit('blur', $event)" @focus="emit('focus', $event)">
            <slot />
        </select>
    </span>
    <span v-else class="input-icon-container right icon arrow-down-small gray" :data-size="size" :data-width="width">
        <template v-if="options">
            <button
                :id="id"
                ref="trigger"
                type="button"
                class="input trigger"
                aria-haspopup="dialog"
                :aria-expanded="open"
                :aria-label="[label, selected?.label ?? placeholder].filter(Boolean).join(': ') || undefined"
                :name="name"
                :disabled="disabled"
                :data-testid="dataTestid"
                @click="show"
                @blur="onBlur"
                @focus="emit('focus', $event)"
            >
                <img v-if="selected?.flag" class="flag" :src="selected.flag" alt="">
                <STThumbnail v-else-if="selected?.image" :src="selected.image" :icon="selected.icon" :size="size === 'small' ? 'small' : 'medium'" />
                <STIcon v-else-if="selected?.icon" :name="selected.icon" :variant="selected.iconVariant" size="small" />
                <span v-if="!iconOnly || !selected?.icon" class="trigger-label" :class="{ placeholder: !selected }">{{ selected?.label ?? placeholder }}</span>
            </button>
            <!-- A browser can only fill in a select, and skips it when it is not displayed -->
            <select v-if="autocomplete" v-model="mappedValue" class="autofill" :autocomplete="autocomplete" :disabled="disabled" tabindex="-1" aria-hidden="true">
                <option v-for="option of options" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <!-- In the body, so a click in the menu does not reach a label or list row around the dropdown -->
            <Teleport to="body">
                <STSheet v-if="open" v-model:open="open" variant="menu" height="content" :align="iconOnly ? 'end' : 'start'" :anchor="trigger" :title="label ?? closeLabel" :close-label="closeLabel" @keydown.esc.stop="onEscape">
                    <STMenu disable-pop :label="label" @submit="open = false">
                        <template v-if="searchable" #prefix>
                            <STMenuSearch v-model="query" />
                        </template>
                        <template v-for="(option, index) of visibleOptions" :key="option.value">
                            <hr v-if="phone && index > 0" class="divider" :data-left="hasImages ? 'image' : (option.icon ? 'icon' : undefined)" aria-hidden="true">
                            <STMenuItem class="option" :data-phone="phone ? '' : undefined" :label="option.label" :description="option.description" check="checkmark" :checked="option.value === model" @click="choose(option)">
                                <template v-if="option.icon || hasImages" #left>
                                    <STThumbnail v-if="option.image" :src="option.image" :icon="option.icon" />
                                    <span v-else class="option-icon" :data-image-width="hasImages ? '' : undefined">
                                        <img v-if="option.flag" class="flag" :src="option.flag" alt="">
                                        <STIcon v-else-if="option.icon" :name="option.icon" :variant="option.iconVariant" size="small" />
                                    </span>
                                </template>
                            </STMenuItem>
                        </template>
                    </STMenu>
                </STSheet>
            </Teleport>
        </template>
        <select v-else :id="id" v-model="mappedValue" class="input" :autocomplete="autocomplete" :name="name" :disabled="disabled" :aria-label="label" :data-testid="dataTestid" @blur="emit('blur', $event)" @focus="emit('focus', $event)">
            <slot />
        </select>
    </span>
</template>

<script lang="ts" setup>
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, nextTick, onMounted, onUpdated, ref, useTemplateRef, watch } from 'vue';
import STMenu from '../overlays/STMenu.vue';
import STMenuItem from '../overlays/STMenuItem.vue';
import STMenuSearch from '../overlays/STMenuSearch.vue';
import STSheet from '../overlays/STSheet.vue';
import STIcon from '../typography/STIcon.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import type { DropdownOption } from './DropdownOption.ts';

const model = defineModel<any>();

const props = withDefaults(defineProps<{
    autocomplete?: string;
    name?: string;
    /** Goes to the select, so the label of an `STInputBox` names it. With `options`, also pass `label`. */
    id?: string;
    disabled?: boolean;
    /** Accessible name for a dropdown without a visible label, such as in the right slot of a list item. */
    label?: string;
    /**
     * small (28 px) and large (40 px) have the height of medium and large filter pills, for a choice between pills.
     * Use small in the right slot of a list row. medium is the height of other inputs. Phones keep a 16 px font so iOS does not zoom.
     *
     * The pill variant has the sizes of a filter pill: small (24 px), medium (28 px) and large (40 px).
     */
    size?: 'small' | 'medium' | 'large';
    /** full fills the width of the container, also in a flex row. default keeps the current width. Not used by the pill variant. */
    width?: 'default' | 'full';
    /**
     * pill looks like a filter pill and is as wide as the selected option, for a choice inside a list row.
     * The native select lies invisibly on top, so phones still open their own picker and iOS does not zoom.
     * Set it once: the variant can not change after the dropdown is shown.
     */
    variant?: 'default' | 'pill';
    dataTestid?: string;
    /**
     * Options with a description, icon or image, instead of option elements in the slot. They open in a menu below the dropdown,
     * and in a bottom sheet on phones. Not used by the pill variant.
     */
    options?: DropdownOption[];
    /** Shows only the icon of the chosen option. Its text shows in the menu, and stays part of the accessible name. For `options` with an icon. */
    iconOnly?: boolean;
    /** Shows a search field above the `options`, for a long list such as countries. */
    searchable?: boolean;
    /** Text while the value is none of the `options`. */
    placeholder?: string;
}>(), {
    autocomplete: undefined,
    name: undefined,
    id: undefined,
    disabled: false,
    label: undefined,
    size: 'medium',
    width: 'default',
    variant: 'default',
    dataTestid: undefined,
    options: undefined,
    iconOnly: false,
    searchable: false,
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
const hasImages = computed(() => props.options?.some(option => option.image || option.flag) ?? false);

const query = ref('');
const visibleOptions = computed(() => {
    const search = normalize(query.value.trim());
    return props.options?.filter(option => normalize(option.label).includes(search)) ?? [];
});
watch(open, () => {
    query.value = '';
});

/** Without accents and capitals, so “belgie” finds “België”. */
function normalize(text: string) {
    return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();
}

function show() {
    // Safari doesn't focus a button when it is clicked. The sheet gives the focus back when it closes.
    trigger.value?.focus();
    open.value = true;
}

/** The menu takes the focus while it is open, but the user didn't leave the field yet. */
function onBlur(event: Event) {
    if (!open.value) {
        emit('blur', event);
    }
}

function onEscape(event: KeyboardEvent) {
    // The first Escape cleared the query of the search field
    if (event.defaultPrevented) {
        return;
    }
    event.preventDefault();
    open.value = false;
}

function choose(option: DropdownOption) {
    model.value = option.value;
    open.value = false;
}

const select = useTemplateRef<HTMLSelectElement>('select');
const selectedText = ref('');

/**
 * Selects the option of the model in the select and shows its text in the pill.
 * The text always follows the model, so it never shows a choice that the parent did not accept.
 */
function syncPill() {
    const element = select.value;
    if (!element) {
        return;
    }
    // Vue keeps the bound value of an option in _value (an internal of Vue's runtime-dom, also used by its v-model on a select),
    // also when it is not a string. The pill tests fail when this changes.
    const options = Array.from(element.options);
    const index = options.findIndex(option => ('_value' in option ? (option as HTMLOptionElement & { _value: unknown })._value : option.value) === model.value);
    if (index !== -1 && element.selectedIndex !== index) {
        element.selectedIndex = index;
    }
    selectedText.value = element.selectedOptions[0]?.text ?? '';
}

function onPillChange() {
    // When the parent does not change the model (or only later), the select goes back to the option of the model
    nextTick(syncPill).catch(console.error);
}

if (props.variant === 'pill') {
    onMounted(syncPill);
    onUpdated(syncPill);
    watch(model, () => nextTick(syncPill));
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use './pill-surface.scss' as pill;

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

    > .autofill {
        position: absolute;
        inset: 0;
        opacity: 0;
        pointer-events: none;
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

// As roomy in the bottom sheet as on a touch screen, also in a narrow window with a mouse
.option[data-phone] {
    min-height: 44px;
    padding-top: 9px;
    padding-bottom: 9px;
}

.option-icon {
    display: flex;
    flex: none;
    justify-content: center;

    // The width of a medium STThumbnail, so the labels line up with those of the options with an image
    &[data-image-width] {
        width: 20px;
    }
}

// 15 px wide without its transparent margin
.flag {
    flex: none;
    width: 18px;
    height: 18px;
}

.divider {
    height: $border-width-thin;
    margin: 0 8px;
    border: 0;
    background: $color-border-lighter;

    // Starts at the label of an STMenuItem, after its padding, the small icon or the image, and the gap on touch screens
    &[data-left='icon'] {
        margin-left: 36px;
    }

    &[data-left='image'] {
        margin-left: 40px;
    }
}

// The same surface as STFilterPill
.st-dropdown-pill {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 calc(var(--pill-padding) - 2px) 0 var(--pill-padding);
    @include pill.surface;
    @include pill.pressable;

    &:has(.pill-select:focus-visible) {
        @include focus-outline;
        outline-offset: 1px;
    }

    &[data-disabled] {
        opacity: 0.5;
        pointer-events: none;
    }
}

.pill-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.pill-icon {
    --st-icon-size: var(--pill-icon-size);
    flex-shrink: 0;
    color: $color-gray-text;
}

// Invisible, but it receives the clicks and taps on the whole pill, border included. 16 px so iOS does not zoom when it gets focus.
.pill-select {
    position: absolute;
    inset: calc(-1 * #{$border-width});
    width: calc(100% + 2 * #{$border-width});
    height: calc(100% + 2 * #{$border-width});
    margin: 0;
    padding: 0;
    border: 0;
    opacity: 0;
    font-size: 16px;
    cursor: pointer;
    appearance: none;

    &:disabled {
        cursor: default;
    }
}
</style>
