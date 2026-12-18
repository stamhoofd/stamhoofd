<template>
    <div class="st-menu" @keydown="onKeydown">
        <header v-if="title" class="header" :data-plain="!showBack && !icon ? '' : undefined">
            <STButton v-if="showBack" variant="icon" icon="arrow-back" size="small" :label="backLabel" @click="pop()" />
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
            <p v-else-if="itemCount === 0 && hasSearch" class="empty" role="status">
                {{ emptyText }}
            </p>
        </div>

        <div v-if="submitLabel" class="footer">
            <STButton variant="primary" width="full" @click="emit('submit')">
                {{ submitLabel }}
            </STButton>
        </div>
    </div>
</template>

<script setup lang="ts">
import { useCanPop, usePop } from '@stamhoofd/browser-navigation';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, ref, shallowRef, useId, useSlots, useTemplateRef, watch } from 'vue';
import STButton from '../actions/STButton.vue';
import STSpinner from '../feedback/STSpinner.vue';
import STIcon from '../typography/STIcon.vue';
import type { MenuFieldRegistration, MenuItemRegistration } from './useMenu.ts';
import { provideMenu } from './useMenu.ts';

const props = defineProps<{
    /** Shown in a small header. With a view to go back to, the header starts with a back arrow. */
    title?: string;
    /** Icon before the title when there is no view to go back to. */
    icon?: string;
    /** Hides the back arrow, also when there is a view to go back to. */
    disablePop?: boolean;
    /** Text of the primary button below the list. Without it, the menu has no button. */
    submitLabel?: string;
    /** Accessible name of the list when there is no title, e.g. "Filters". */
    label?: string;
    /** More items are on their way: a spinner below the items, instead of the text that nothing matches. */
    loading?: boolean;
}>();

const emit = defineEmits<{
    /** The button below the list, Enter in the field above the list, or a click or Enter on a checkmark item that is already checked. */
    'submit': [];
    /** The spinner of `loading` scrolled into view (true) or out of view (false): load the next items while it is visible. */
    'reach-end': [reached: boolean];
}>();

defineSlots<{
    /** Above the list, outside the scrolling area: an STMenuSearch or an STMenuField. */
    prefix?(): any;
    /** The items, optionally grouped in STMenuSection. */
    default?(): any;
}>();

const $t = useTranslate();
const backLabel = $t('%Vz');
const emptyText = $t('%1XB');
const loadingText = $t('%v1');

const canPop = useCanPop();
const pop = usePop();
const showBack = computed(() => canPop.value && !props.disablePop);

const titleId = useId();
const listId = useId();
const listElement = useTemplateRef('list');
const prefixElement = useTemplateRef('prefix');
const bodyElement = useTemplateRef('body');
const loaderElement = useTemplateRef('loader');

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
const hasSearch = ref(false);
const activeId = ref<string | null>(null);

/** The enabled items in the order they appear. */
function getItems() {
    return items
        .filter(item => !item.disabled() && item.element())
        .sort((a, b) => a.element()!.compareDocumentPosition(b.element()!) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
}

function select(id: string | null) {
    activeId.value = id;
}

function choose(item: MenuItemRegistration) {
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
    registerSearch: () => {
        hasSearch.value = true;
        return () => {
            hasSearch.value = false;
        };
    },
    select,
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

onMounted(() => {
    keepSelectionValid();
    focusListWithoutField();
});
onActivated(focusListWithoutField);

function isInField(target: EventTarget | null) {
    return !!field.value && target instanceof Node && !!prefixElement.value?.contains(target);
}

/** Only keys in the field or search field above the list and in the list itself: buttons handle their own keys. */
function isFromMenu(target: EventTarget | null) {
    return target === listElement.value || ((hasSearch.value || !!field.value) && target instanceof Node && !!prefixElement.value?.contains(target));
}

function isTypingInText(target: EventTarget | null) {
    return (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target.value.length > 0;
}

function onKeydown(event: KeyboardEvent) {
    if (event.isComposing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !isFromMenu(event.target)) {
        return;
    }
    const available = getItems();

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
            if (!active) {
                return;
            }
            event.preventDefault();
            choose(active);
            break;
        }
        case ' ': {
            // A space in a search query is text
            if (!active || isTypingInText(event.target)) {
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
    // Like ContextMenuView: the rows are 7px from the edge with a radius of 9px, so they follow the 16px corners of
    // the sheet (16 - 7 = 9). STMenuSection uses the padding to draw its line from edge to edge.
    --st-menu-list-padding: 7px;

    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    // A positionable sheet sets the width of a menu in it. In a modal, the menu is at most as high as the modal, so the list scrolls.
    width: var(--st-menu-sheet-width, auto);
    max-height: var(--popup-height, 100%);
    min-height: 0;
    color: $color-dark;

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

        > .list {
            padding: 8px var(--st-menu-list-padding);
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
        padding: 4px 8px 8px;
    }
}
</style>
