<template>
    <STMenu :title="title" :submit-label="applyText" spacing="large" @submit="apply">
        <template #list-prefix>
            <div ref="content" class="st-dropdown-option-details" role="group" :aria-label="option.label" tabindex="-1" @keydown="onKeydown">
                <div class="name">
                    <STThumbnail v-if="option.image" :src="option.image" :icon="option.icon" />
                    <div class="label">
                        {{ option.label }}
                        <span v-if="option.detail" class="detail">{{ option.detail }}</span>
                    </div>
                </div>
                <STSecondaryText v-if="option.section" :label="option.section" />
                <STSecondaryText v-if="option.description" :label="option.description" />
            </div>
        </template>
    </STMenu>
</template>

<script lang="ts" setup>
import { usePop } from '@stamhoofd/browser-navigation';
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { onMounted, useTemplateRef } from 'vue';
import STMenu from '../overlays/STMenu.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import type { DropdownOption } from './DropdownOption.ts';

/** Everything about one of the `options` of an STDropdown, opened with the info button of the option in its menu. */
const props = defineProps<{
    /** The label of the dropdown. */
    title?: string;
    option: DropdownOption;
    /** Chooses the option and closes the menu. */
    applyHandler: () => Promise<void>;
}>();

const $t = useTranslate();
const applyText = $t('%bt');
const pop = usePop();
const content = useTemplateRef('content');

// There are no items that take the focus, and without the focus the keys do nothing
onMounted(() => content.value?.focus({ preventScroll: true }));

function apply() {
    props.applyHandler().catch(console.error);
}

function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.repeat) {
        event.preventDefault();
        apply();
    } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        pop()?.catch(console.error);
    }
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles';

.st-dropdown-option-details {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 14px 20px 18px;
    outline: none;

    > .name {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    > .name > .label {
        @extend %style-title-list;
        min-width: 0;
        overflow-wrap: anywhere;

        // Moves to the next line as a whole
        > .detail {
            display: inline-block;
            color: $color-gray-text;
            font-size: 13px;
        }
    }
}
</style>
