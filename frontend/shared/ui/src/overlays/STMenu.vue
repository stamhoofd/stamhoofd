<template>
    <div class="st-menu" :data-width="width" :data-spacing="spacing" @keydown="onKeydown" @pointerdown.capture="onPointerdown">
        <header v-if="title" class="header" :data-plain="!showBack && !icon ? '' : undefined" :data-back="showBack ? '' : undefined">
            <!-- A touch area from the left edge of the header, that never reaches above its top, where a bottom sheet has its handle. The arrow is centered above the border of the header: 20 px and 9.5 px below the top of the 40 px header, or 24 px and 11.5 px below the top of the 48 px header on touch screens. -->
            <STButton v-if="showBack" variant="icon" icon="arrow-back" :size="coarsePointer ? 'medium' : 'small'" :label="backLabel" :touch-area="{ top: coarsePointer ? 11 : 9, left: 10 }" @click="pop()" />
            <span v-else-if="icon" class="header-icon">
                <STIcon :name="icon" size="small" />
            </span>
            <h2 :id="titleId" class="title">
                {{ title }}
            </h2>
        </header>

        <div v-if="$slots.prefix" ref="prefix" class="prefix">
            <slot name="prefix" />
        </div>

        <div ref="body" class="body">
            <div v-if="$slots['list-prefix']" class="list-prefix" @focusin="revealFocused">
                <slot name="list-prefix" />
            </div>
            <div
                :id="listId"
                ref="list"
                class="list"
                role="listbox"
                :tabindex="$slots.prefix && !hasSearch && !field ? 0 : -1"
                :aria-labelledby="title ? titleId : undefined"
                :aria-label="title ? undefined : label"
                :aria-activedescendant="activeId ?? undefined"
            >
                <slot />
            </div>
            <p v-if="loading" ref="loader" class="loader" role="status" :aria-label="loadingText">
                <STSpinner />
            </p>
            <p v-else-if="itemCount === 0 && (hasSearch || emptyText)" class="empty" role="status">
                {{ emptyText ?? noResultsText }}
            </p>
        </div>

        <div v-if="$slots.footer" class="footer actions">
            <slot name="footer" />
        </div>
        <div v-else-if="submitLabel" class="footer">
            <STButton variant="primary" width="full" @click="emit('submit')">
                {{ submitLabel }}
            </STButton>
        </div>
    </div>
</template>

<script setup lang="ts">
import { useCanPop, useFocused, usePop } from '@stamhoofd/browser-navigation';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, useId, useSlots, useTemplateRef, watch } from 'vue';
import STButton from '../actions/STButton.vue';
import STSpinner from '../feedback/STSpinner.vue';
import { useCoarsePointer } from '../hooks/useCoarsePointer.ts';
import STIcon from '../typography/STIcon.vue';
import type { MenuFieldRegistration, MenuItemRegistration, MenuSearchRegistration } from './useMenu.ts';
import { provideMenu, useSelectionVisibility } from './useMenu.ts';

const props = defineProps<{
    /** Shown in a small header. With a view to go back to, the header starts with a back arrow. */
    title?: string;
    /** Icon before the title when there is no view to go back to. */
    icon?: string;
    /** Hides the back arrow, also when there is a view to go back to. Escape then closes the sheet around the menu, and Backspace never goes back. */
    disablePop?: boolean;
    /** Text of the primary button below the list. Without it, the menu has no button. */
    submitLabel?: string;
    /** Accessible name of the list when there is no title, e.g. "Filters". */
    label?: string;
    /** More items are on their way: a spinner below the items, instead of the text that nothing matches. */
    loading?: boolean;
    /**
     * Shown when the list has no items, instead of “Geen resultaten”, such as that there is nothing to choose from yet.
     * Without a search field, the menu only shows a text for an empty list with this prop.
     */
    emptyText?: string;
    /**
     * Wide: wider than the other views in a positionable sheet, as wide as its default width (400px) when there is room
     * for it, e.g. for a list of filter pills. In a bottom sheet, the menu always takes the full width.
     */
    width?: 'default' | 'wide';
    /** Large: more room around the items and a title without back arrow or icon, such as for a menu with fields above its list. */
    spacing?: 'default' | 'large';
}>();

const emit = defineEmits<{
    /** The button below the list, Enter in the field above the list, or a click or Enter on a checkmark item that is already checked. */
    'submit': [];
    /** The spinner of `loading` scrolled into view (true) or out of view (false): load the next items while it is visible. */
    'reach-end': [reached: boolean];
}>();

defineSlots<{
    /** Above the list, outside the scrolling area: an STMenuSearch or an STMenuField. */
    'prefix'?(): any;
    /** Above the items, in the scrolling area: content that is not an item, such as an STConditionList. */
    'list-prefix'?(): any;
    /** Below the list, outside the scrolling area: one or two small text buttons that are no items, such as a reset button. Replaces the button of `submitLabel`. */
    'footer'?(): any;
    /** The items, optionally grouped in STMenuSection. */
    'default'?(): any;
}>();

const $t = useTranslate();
const backLabel = $t('%Vz');
const noResultsText = $t('%1XB');
const loadingText = $t('%v1');

const canPop = useCanPop();
const pop = usePop();
const showBack = computed(() => canPop.value && !props.disablePop);
// A larger back arrow and title on touch screens
const coarsePointer = useCoarsePointer();
// False while something covers the menu, such as the calendar of a date field: Escape closes that first
const isFocused = useFocused();

const titleId = useId();
const listId = useId();
const listElement = useTemplateRef('list');
const prefixElement = useTemplateRef('prefix');
const bodyElement = useTemplateRef('body');
const loaderElement = useTemplateRef('loader');

/**
 * Keeps what gets the focus above the items in view, such as an add button below a long list. Only the menu scrolls,
 * also when the focus moved with `preventScroll`, such as in a view that slides in.
 */
function revealFocused(event: FocusEvent) {
    const body = bodyElement.value;
    if (!body || !(event.target instanceof Element)) {
        return;
    }
    const bounds = body.getBoundingClientRect();
    const target = event.target.getBoundingClientRect();
    // In a bottom sheet the body runs on below the keyboard and the home indicator, which it pads
    const visibleBottom = bounds.bottom - (parseFloat(getComputedStyle(body).scrollPaddingBottom) || 0);
    if (target.top < bounds.top) {
        body.scrollTop -= bounds.top - target.top;
    } else if (target.bottom > visibleBottom) {
        body.scrollTop += target.bottom - visibleBottom;
    }
}

let reachedEnd = false;
function setReachedEnd(reached: boolean) {
    if (reached !== reachedEnd) {
        reachedEnd = reached;
        emit('reach-end', reached);
    }
}

let observer: IntersectionObserver | null = null;
watch(loaderElement, (loader) => {
    observer?.disconnect();
    observer = null;
    if (!loader) {
        setReachedEnd(false);
        return;
    }
    observer = new IntersectionObserver((entries) => {
        setReachedEnd(entries.some(entry => entry.isIntersecting));
    }, { root: bodyElement.value });
    observer.observe(loader);
});
onBeforeUnmount(() => {
    observer?.disconnect();
});

const items: MenuItemRegistration[] = [];
const itemCount = ref(0);
const field = shallowRef<MenuFieldRegistration | null>(null);
const search = shallowRef<MenuSearchRegistration | null>(null);
const hasSearch = computed(() => !!search.value);
const activeId = ref<string | null>(null);

/**
 * Like `:focus-visible`: the selected item only gets a background once the arrow keys, typing on a hardware keyboard or
 * the mouse moved the selection. Until then, and after a touch, no row looks selected, while Enter still chooses it.
 */
const showsActive = useSelectionVisibility();
// A finger or pen. Typing in a text field then comes from an on-screen keyboard, which has no arrow keys.
let usesTouch = matchMedia('(pointer: coarse)').matches;

function onPointerdown(event: PointerEvent) {
    usesTouch = event.pointerType !== 'mouse';
    if (usesTouch) {
        showsActive.value = false;
    }
}

function showsSelectionAfter(event: KeyboardEvent) {
    const inText = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable);
    return !usesTouch || !inText || event.key === 'ArrowDown' || event.key === 'ArrowUp';
}

/** The enabled items in the order they appear. */
function getItems() {
    return items
        .filter(item => !item.disabled() && item.element())
        .sort((a, b) => a.element()!.compareDocumentPosition(b.element()!) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
}

function select(id: string | null) {
    activeId.value = id;
}

// The item that opened the next view, selected again when going back to this menu
let chosen: { id: string; value: string | undefined } | null = null;

function choose(item: MenuItemRegistration) {
    chosen = { id: item.id, value: item.value() };
    if (item.submits()) {
        emit('submit');
    } else {
        item.activate();
    }
}

function move(item: MenuItemRegistration) {
    select(item.id);
    item.element()?.scrollIntoView({ block: 'nearest' });
}

/** Without a field, an item is always selected, so Enter works right after typing a search query. */
function selectFirst() {
    nextTick(() => {
        select(field.value ? null : (getItems()[0]?.id ?? null));
    }).catch(console.error);
}

let checkScheduled = false;
function keepSelectionValid() {
    if (checkScheduled) {
        return;
    }
    checkScheduled = true;
    nextTick(() => {
        checkScheduled = false;
        const available = getItems();
        if (activeId.value !== null && available.some(item => item.id === activeId.value)) {
            return;
        }
        select(field.value ? null : (available[0]?.id ?? null));
    }).catch(console.error);
}

provideMenu({
    listId,
    activeId,
    showsActive,
    registerItem: (item) => {
        items.push(item);
        itemCount.value = items.length;
        keepSelectionValid();
        return () => {
            items.splice(items.indexOf(item), 1);
            itemCount.value = items.length;
            keepSelectionValid();
        };
    },
    registerField: (registration) => {
        field.value = registration;
        select(null);
        return (hadFocus) => {
            if (field.value !== registration) {
                return;
            }
            field.value = null;
            // Keep the keys working when the focused field disappears, e.g. for an operator without a value
            if (hadFocus) {
                nextTick(() => listElement.value?.focus({ preventScroll: true })).catch(console.error);
            }
            keepSelectionValid();
        };
    },
    registerSearch: (registration) => {
        search.value = registration;
        return () => {
            if (search.value === registration) {
                search.value = null;
            }
        };
    },
    select,
    hover: (id) => {
        select(id);
        showsActive.value = true;
    },
    choose: (id) => {
        const item = items.find(item => item.id === id);
        if (item) {
            choose(item);
        }
    },
    selectFirst,
    refresh: keepSelectionValid,
});

const slots = useSlots();

// Without a search or input field, the list takes the focus, so the keys work as soon as the view shows
function focusListWithoutField() {
    if (!slots.prefix) {
        listElement.value?.focus({ preventScroll: true });
    }
}

/**
 * Back from the view an item opened, that item is selected again. The list can have rendered again in the meantime,
 * e.g. because the search query was cleared, so the item is found by its value.
 */
function selectChosen() {
    if (!chosen) {
        return;
    }
    const { id, value } = chosen;
    nextTick(() => {
        const available = getItems();
        const item = available.find(item => value !== undefined ? item.value() === value : item.id === id);
        if (item && !field.value) {
            move(item);
        }
    }).catch(console.error);
    chosen = null;
}

// Backspace that is still held down after going back to this menu would delete its search query
let ignoreHeldBackspace = false;

onMounted(() => {
    keepSelectionValid();
    focusListWithoutField();
});
onActivated(() => {
    ignoreHeldBackspace = true;
    focusListWithoutField();
    selectChosen();
});

function isInField(target: EventTarget | null) {
    return !!field.value && target instanceof Node && !!prefixElement.value?.contains(target);
}

/** Only keys in the field or search field above the list and in the list itself: buttons handle their own keys. */
function isFromMenu(target: EventTarget | null) {
    return target === listElement.value || ((hasSearch.value || !!field.value) && target instanceof Node && !!prefixElement.value?.contains(target));
}

/**
 * A space after a search query ticks the selected item, so "kap" and a space ticks "Kapoenen". It stays text when the
 * selected item has no checkbox or checkmark, or when an item continues with a space after the query, like "Jong Givers".
 */
function spaceIsText(active: MenuItemRegistration, available: MenuItemRegistration[], query: string) {
    if (!active.checkable()) {
        return true;
    }
    const text = (query.trim() + ' ').toLocaleLowerCase();
    return available.some(item => item.label().toLocaleLowerCase().includes(text));
}

function isTypingInText(target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement {
    return (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target.value.length > 0;
}

/**
 * A space or Enter typed while the server still searches for the query, so no item is selected yet. Once the results
 * are there, Enter chooses the selected item, and a space ticks it or becomes text, by the same rule as after the results.
 */
let pendingKey: { key: ' ' | 'Enter'; input: HTMLInputElement | HTMLTextAreaElement; query: string } | null = null;

function typeSpace(input: HTMLInputElement | HTMLTextAreaElement) {
    input.setRangeText(' ', input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Typing on before the results are there: a space was text, an Enter is forgotten. */
function typePendingKey() {
    if (!pendingKey) {
        return;
    }
    const { key, input, query } = pendingKey;
    pendingKey = null;
    if (key === ' ' && input.value === query) {
        typeSpace(input);
    }
}

function resolvePendingKey() {
    if (!pendingKey) {
        return;
    }
    const available = getItems();
    // Without a field, the first item gets selected right after the items rendered
    const active = available.find(item => item.id === activeId.value) ?? (field.value ? undefined : available[0]);
    if (!active && props.loading) {
        return;
    }
    const { key, input, query } = pendingKey;
    if (input.value !== query) {
        // The query changed in the meantime, e.g. Escape cleared it
        pendingKey = null;
        return;
    }
    if (key === 'Enter') {
        pendingKey = null;
        if (active) {
            choose(active);
        }
        return;
    }
    if (active && !spaceIsText(active, available, query)) {
        pendingKey = null;
        active.activate();
        return;
    }
    typePendingKey();
}

// The items of the results register once they mounted
watch([activeId, () => props.loading], () => {
    nextTick(resolvePendingKey).catch(console.error);
});
onDeactivated(() => {
    pendingKey = null;
});

/** The search or input field above the list has text that Backspace can delete. */
function hasText() {
    return (!!field.value && !field.value.isEmpty()) || (!!search.value && !search.value.isEmpty());
}

function isPrintable(event: KeyboardEvent) {
    return event.key.length === 1 && event.key !== ' ';
}

/** Escape anywhere in the menu, and Backspace when there is no text to delete, go back to the previous view. */
function goesBack(event: KeyboardEvent) {
    if (!showBack.value || !isFocused.value) {
        // Without a view to go back to, Escape closes the sheet or popup around the menu
        return false;
    }
    if (event.key === 'Escape') {
        return true;
    }
    return event.key === 'Backspace' && isFromMenu(event.target) && !hasText();
}

function onKeydown(event: KeyboardEvent) {
    if (event.isComposing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
        return;
    }

    if (event.key === 'Backspace' && event.repeat && ignoreHeldBackspace) {
        event.preventDefault();
        return;
    }
    if (!event.repeat) {
        ignoreHeldBackspace = false;
    }

    if (isPrintable(event) || event.key === ' ' || event.key === 'Backspace' || event.key === 'Delete') {
        typePendingKey();
    }

    if (goesBack(event)) {
        event.preventDefault();
        // Holding Backspace to clear the field should not also go back
        if (!event.repeat) {
            pop()?.catch(console.error);
        }
        return;
    }

    if (!isFromMenu(event.target)) {
        return;
    }
    if (showsSelectionAfter(event)) {
        showsActive.value = true;
    }
    const available = getItems();

    // Typing while an operator is selected continues in the field above the list
    if (event.target === listElement.value && field.value && (isPrintable(event) || event.key === 'Backspace')) {
        // The browser types the key in the field that has the focus after this keydown
        field.value.focus();
        return;
    }

    // The field above the list is the first position: arrow down leaves it, Enter submits
    if (isInField(event.target)) {
        if (event.key === 'ArrowDown' && available.length) {
            event.preventDefault();
            move(available[0]);
            listElement.value?.focus({ preventScroll: true });
        } else if (event.key === 'Enter') {
            event.preventDefault();
            emit('submit');
        }
        return;
    }

    const index = available.findIndex(item => item.id === activeId.value);
    const active = available[index] as MenuItemRegistration | undefined;

    switch (event.key) {
        case 'ArrowRight': {
            const showInfo = isTypingInText(event.target) ? null : active?.showInfo();
            if (active && showInfo) {
                event.preventDefault();
                chosen = { id: active.id, value: active.value() };
                showInfo();
            }
            break;
        }
        case 'ArrowDown': {
            event.preventDefault();
            const next = available[Math.min(index + 1, available.length - 1)];
            if (next) {
                move(next);
            }
            break;
        }
        case 'ArrowUp': {
            event.preventDefault();
            if (index <= 0 && field.value) {
                select(null);
                field.value.focus();
            } else if (index > 0) {
                move(available[index - 1]);
            }
            break;
        }
        case 'Enter': {
            if (!active && props.loading && isTypingInText(event.target)) {
                event.preventDefault();
                pendingKey = { key: 'Enter', input: event.target, query: event.target.value };
                break;
            }
            if (!active) {
                return;
            }
            event.preventDefault();
            choose(active);
            break;
        }
        case ' ': {
            const typing = isTypingInText(event.target);
            if (typing && !active && props.loading) {
                event.preventDefault();
                pendingKey = { key: ' ', input: event.target, query: event.target.value };
                break;
            }
            if (!active || (typing && spaceIsText(active, available, (event.target as HTMLInputElement | HTMLTextAreaElement).value))) {
                return;
            }
            event.preventDefault();
            active.activate();
            break;
        }
    }
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

.st-menu {
    // Same inset and spacing as ContextMenuView, with STMenuItem using the same radius. STMenuSection uses the
    // padding to draw its line from edge to edge.
    --st-menu-list-padding: 7px;
    --st-menu-list-vertical-padding: 8px;

    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    // In a bottom sheet: below its handle, which lies over the top of its content. Positionable sheets set these to 0.
    padding-top: var(--st-safe-area-top, 0px);
    // The home indicator and the keyboard lie over the bottom of a bottom sheet, which runs on below them. The list
    // pads them at the end of what it scrolls, or the footer below it, so nothing is cut off above them.
    --st-menu-safe-area-bottom: max(var(--st-safe-area-bottom, 0px), var(--keyboard-height, 0px));
    // A positionable sheet sets the width of a menu in it, and of a wide menu. The menu is at most as high as the
    // modal, or as the room an STBottomSheet gives its content, so the list scrolls and the header and button stay in
    // place.
    width: var(--st-menu-sheet-width, auto);
    max-height: var(--popup-height, var(--st-bottom-sheet-content-max-height, 100%));
    min-height: 0;
    color: $color-dark;
    // A menu slides over the previous one in a navigation controller, which should not show through it
    background: var(--color-current-background, #{$color-background});

    &[data-width='wide'] {
        width: var(--st-menu-sheet-wide-width, var(--st-menu-sheet-width, auto));
    }

    &[data-spacing='large'] {
        --st-menu-list-padding: 12px;
        --st-menu-list-vertical-padding: 14px;

        > .header[data-plain] {
            padding: 0 20px;
        }
    }

    > .header {
        display: flex;
        flex: none;
        align-items: center;
        gap: 4px;
        box-sizing: border-box;
        height: 40px;
        padding: 0 15px 0 10px;
        border-bottom: $border-width-thin solid $color-border-lighter;

        // Without back arrow or icon, the title lines up with the labels of the items
        &[data-plain] {
            padding-left: 15px;
        }

        // On touch screens, the header is higher for the larger title. The touch area of the back arrow reaches into
        // the start of the title. The title stays above the Android hit animation of the arrow, and lets taps through
        // to the arrow.
        @media (pointer: coarse) {
            height: 48px;

            &[data-back] > .title {
                position: relative;
                pointer-events: none;
            }
        }

        > .header-icon {
            display: flex;
            flex: none;
            align-items: center;
            justify-content: center;
            width: 24px;
            height: 24px;
            color: $color-dark;
        }

        > .title {
            min-width: 0;
            overflow: hidden;
            font-size: 14px;
            font-weight: $font-weight-semibold;
            line-height: 20px;
            text-overflow: ellipsis;
            white-space: nowrap;

            // Closer to the titles of the views on a phone (26 or 28 px)
            @media (pointer: coarse) {
                font-size: 20px;
                line-height: 24px;
            }
        }
    }

    > .prefix {
        flex: none;
    }

    > .body {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;

        &:last-child {
            padding-bottom: var(--st-menu-safe-area-bottom);
            scroll-padding-bottom: var(--st-menu-safe-area-bottom);
        }

        > .list {
            padding: var(--st-menu-list-vertical-padding) var(--st-menu-list-padding);
            outline: none;

            &:empty {
                display: none;
            }
        }

        > .empty {
            @extend %style-context-menu-item;
            padding: 10px 15px;
            color: $color-gray-1;
        }

        > .loader {
            display: flex;
            justify-content: center;
            padding: 8px 0 12px;
        }
    }

    > .footer {
        flex: none;
        padding: 0 8px calc(8px + var(--st-menu-safe-area-bottom));

        &.actions {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 15px;
            padding: 10px 16px calc(10px + var(--st-menu-safe-area-bottom));
            border-top: $border-width-thin solid $color-border-lighter;
        }
    }

    &[data-spacing='large'] > .footer.actions {
        padding: 14px 20px calc(14px + var(--st-menu-safe-area-bottom));
    }
}
</style>
