<template>
    <div class="input-with-buttons st-search-bar">
        <div>
            <form novalidate class="input-icon-container icon search small gray" role="search" @submit.prevent="blur">
                <input
                    ref="input"
                    :value="model"
                    class="input"
                    name="search"
                    type="search"
                    inputmode="search"
                    enterkeyhint="search"
                    autocorrect="off"
                    autocomplete="off"
                    :spellcheck="false"
                    autocapitalize="off"
                    :placeholder="label"
                    :aria-label="label"
                    data-testid="search-input"
                    @input="onInput"
                >
            </form>
        </div>
        <div v-if="$slots.default" class="actions">
            <slot />
        </div>
    </div>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { computed, useTemplateRef } from 'vue';

const props = withDefaults(defineProps<{
    placeholder?: string;
}>(), {
    placeholder: undefined,
});

const $t = useTranslate();
const label = computed(() => props.placeholder ?? $t('%KC'));

defineSlots<{
    /** Buttons to the right of the search field, e.g. an STFilterButton. */
    default?(): any;
}>();

const model = defineModel<string>({ default: '' });
const input = useTemplateRef('input');

/** Not `v-model`: many keyboards on Android only finish a word later, and `v-model` waits for that. */
function onInput(event: Event) {
    model.value = (event.target as HTMLInputElement).value;
}

/** Submitting only closes the keyboard: the results already follow the model. */
function blur() {
    input.value?.blur();
}

defineExpose({
    focus: () => input.value?.focus(),
});
</script>

<style scoped lang="scss">
.st-search-bar {
    > div:first-child {
        min-width: 0;
    }

    > .actions {
        display: flex;
        align-items: center;
        gap: 20px;

        // Only filter buttons
        &:not(:has(> :not([data-filter-button]))) {
            gap: 10px;
            --st-filter-button-inner-edge: -5px;
        }
    }
}
</style>
