<template>
    <div class="st-menu-search">
        <STIcon class="search-icon" name="search" size="small" />
        <STInput
            ref="input"
            v-model="model"
            class="search-input"
            variant="borderless"
            inputmode="search"
            :label="label"
            :placeholder="label"
            :role="menu ? 'combobox' : undefined"
            :aria-expanded="menu ? 'true' : undefined"
            :aria-autocomplete="menu ? 'list' : undefined"
            :aria-controls="menu?.listId"
            :aria-activedescendant="menu?.activeId.value ?? undefined"
            enterkeyhint="go"
            autocorrect="off"
            autocomplete="off"
            :spellcheck="false"
            autocapitalize="off"
            data-testid="menu-search"
            @input="onInput"
            @keydown="onKeydown"
        />
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, onActivated, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import STInput from '../inputs/STInput.vue';
import STIcon from '../typography/STIcon.vue';
import { useMenu } from './useMenu.ts';

const props = defineProps<{
    /** Placeholder and accessible name. Defaults to "Zoeken". */
    placeholder?: string;
    /** For a menu that shows something else than STMenuItems, such as a grid of icons. The parent handles the arrow keys and Enter. */
    standalone?: boolean;
}>();

const $t = useTranslate();
const label = computed(() => props.placeholder ?? $t('%KC'));

const model = defineModel<string>({ default: '' });
const input = useTemplateRef('input');
const surroundingMenu = useMenu();
const menu = props.standalone ? null : surroundingMenu;

// The items change with the query, so select the first result again
watch(model, () => {
    menu?.selectFirst();
});

/** `v-model` alone waits until the keyboard finishes the word, on Android sometimes only when the field loses the focus. */
function onInput(event: Event) {
    model.value = (event.target as HTMLInputElement).value;
}

// `v-model` also does not change the field before the word is finished, and would then bring back a query that the parent cleared
watch(model, (value) => {
    const field = input.value?.$el as HTMLInputElement | undefined;
    if (field && field.value !== value) {
        field.value = value;
    }
}, { flush: 'post' });

// Escape first clears the query. With an empty query, the STMenu goes back or the sheet closes.
function onKeydown(event: KeyboardEvent) {
    // A held Escape after going back to this menu keeps its query
    if (event.key === 'Escape' && !event.repeat && model.value !== '' && !event.isComposing) {
        event.preventDefault();
        model.value = '';
    }
}

// Also when the view shows again after going back in a navigation controller. Not on a touch screen: there the
// keyboard would open right away and cover the list.
function focusOnShow() {
    if (matchMedia('(pointer: coarse)').matches) {
        return;
    }
    input.value?.focus({ preventScroll: true });
}
let unregister: (() => void) | null = null;
onMounted(() => {
    unregister = menu?.registerSearch({ isEmpty: () => model.value === '' }) ?? null;
    focusOnShow();
});
onBeforeUnmount(() => {
    unregister?.();
});
onActivated(focusOnShow);

defineExpose({
    focus: () => input.value?.focus(),
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-menu-search {
    display: flex;
    align-items: center;
    gap: 10px;
    box-sizing: border-box;
    height: 42px;
    padding: 0 15px;
    border-bottom: $border-width-thin solid $color-border-lighter;
    color: $color-gray-1;

    // Higher than the header of the menu (48 px), so it is easy to tap
    @media (pointer: coarse) {
        height: 54px;
    }

    > .search-input {
        flex: 1 1 auto;
        min-width: 0;
    }
}
</style>
