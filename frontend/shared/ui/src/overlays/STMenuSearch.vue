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
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            :aria-controls="menu?.listId"
            :aria-activedescendant="menu?.activeId.value ?? undefined"
            enterkeyhint="go"
            autocorrect="off"
            autocomplete="off"
            :spellcheck="false"
            autocapitalize="off"
            data-testid="menu-search"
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
    /** The server searches the items: a space after the query is always text, instead of ticking the selected item. */
    serverSearch?: boolean;
}>();

const $t = useTranslate();
const label = computed(() => props.placeholder ?? $t('%KC'));

const model = defineModel<string>({ default: '' });
const input = useTemplateRef('input');
const menu = useMenu();

// The items change with the query, so select the first result again
watch(model, () => {
    menu?.selectFirst();
});

// Escape first clears the query. With an empty query, the STMenu goes back or the sheet closes.
function onKeydown(event: KeyboardEvent) {
    // A held Escape after going back to this menu keeps its query
    if (event.key === 'Escape' && !event.repeat && model.value !== '' && !event.isComposing) {
        event.preventDefault();
        model.value = '';
    }
}

// Also when the view shows again after going back in a navigation controller
function focusOnShow() {
    input.value?.focus({ preventScroll: true });
}
let unregister: (() => void) | null = null;
onMounted(() => {
    unregister = menu?.registerSearch({ isEmpty: () => model.value === '', serverSearch: () => props.serverSearch }) ?? null;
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

    > .search-input {
        flex: 1 1 auto;
        min-width: 0;
    }
}
</style>
