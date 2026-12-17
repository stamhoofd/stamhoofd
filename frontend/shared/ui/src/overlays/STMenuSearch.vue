<template>
    <div class="st-menu-search">
        <STIcon class="search-icon" name="search" size="small" />
        <input
            ref="input"
            v-model="model"
            class="search-input"
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            :aria-controls="menu?.listId"
            :aria-activedescendant="menu?.activeId.value ?? undefined"
            :aria-label="label"
            :placeholder="label"
            enterkeyhint="go"
            autocorrect="off"
            autocomplete="off"
            :spellcheck="false"
            autocapitalize="off"
            data-testid="menu-search"
        >
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, onActivated, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import STIcon from '../typography/STIcon.vue';
import { useMenu } from './useMenu.ts';

const props = defineProps<{
    /** Placeholder and accessible name. Defaults to "Zoeken". */
    placeholder?: string;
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

// Also when the view shows again after going back in a navigation controller
function focusOnShow() {
    input.value?.focus({ preventScroll: true });
}
let unregister: (() => void) | null = null;
onMounted(() => {
    unregister = menu?.registerSearch() ?? null;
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
@use '@stamhoofd/scss/base/text-styles';

.st-menu-search {
    display: flex;
    align-items: center;
    gap: 10px;
    box-sizing: border-box;
    height: 42px;
    padding: 0 14px;
    border-bottom: $border-width-thin solid $color-border-lighter;
    color: $color-gray-1;

    > .search-input {
        @extend %style-context-menu-item;
        flex: 1 1 auto;
        min-width: 0;
        height: 100%;
        padding: 0;
        border: 0;
        outline: none;
        background: none;
        color: $color-dark;
        appearance: none;

        &::placeholder {
            color: $color-gray-1;
            opacity: 1;
        }

        &::-webkit-search-cancel-button {
            display: none;
        }
    }
}
</style>
