<template>
    <div class="st-table-row-title" :data-with-value="value || note ? '' : undefined">
        <div class="content">
            <div class="text">
                <div class="title" :class="{ monospace }">
                    <strong>{{ $slots.suffix ? title.slice(0, title.length - titleEnd.length) : title }}<span v-if="$slots.suffix" class="title-end">{{ titleEnd }}<span class="visual-suffix"><slot name="suffix" /></span></span></strong>
                    <template v-if="suffix">
                        {{ ' ' }}<span class="suffix">{{ suffix }}</span>
                    </template>
                </div>
                <div v-if="$slots.description || (value && note)" class="description">
                    <span v-if="value && note" class="note">{{ note }}</span>
                    <slot name="description" />
                </div>
            </div>
            <div v-if="$slots.right" class="right">
                <slot name="right" />
            </div>
        </div>
        <strong v-if="value" class="value">{{ value }}</strong>
        <span v-else-if="note" class="value note">{{ note }}</span>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
    /** Who or what the row is about. A long title continues on the next line. */
    title: string;
    /** For a title that is a code, such as a discount code. */
    monospace?: boolean;
    /** Gray text directly after the title, such as a number or an age. */
    suffix?: string;
    /** Short text at the end of the title line, such as a count or formatted amount. */
    value?: string;
    /** Quiet text at the end of the row: below the value, such as the part of an amount that is already paid, or in its place, such as a date. Then it stays on one line. */
    note?: string;
}>();

defineSlots<{
    /** Something small directly after the title, such as an STThumbnailStack. It never stands alone on a line. */
    suffix?: () => unknown;
    /** Gray lines below the title, as wide as the row: STFactLine or STSecondaryText. */
    description?: () => unknown;
    /**
     * Only what needs attention, usually an STTag per status. They sit at the right of the title if they all fit there,
     * and otherwise together below the text. On a phone they are always below the text if there is a value or note.
     */
    right?: () => unknown;
}>();

// The end of the title stays on one line with #suffix. Not the whole last word, which can be wider than the row.
const titleEnd = computed(() => props.title.match(/\S{1,8}\s*$/u)?.[0] ?? '');
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-table-row-title {
    min-width: 0;
    container-type: inline-size;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    color: $color-dark;
    font-size: 14px;
    line-height: 20px;
    font-variant-numeric: tabular-nums;

    strong {
        font-weight: 600;
    }
}

.content {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 7px 12px;
}

.text {
    flex: 1 1 auto;
    min-width: 0;
}

.title {
    overflow-wrap: anywhere;

    &.monospace > strong {
        font-family: monospace;
    }
}

.title-end {
    white-space: nowrap;
}

// Can be as high as the line without making it higher
.visual-suffix {
    display: inline-flex;
    margin: -4px 0 -4px 6px;
    vertical-align: middle;
}

// Moves to the next line as a whole
.suffix {
    display: inline-block;
    max-width: 100%;
    color: $color-gray-1;
    font-size: 13px;
    font-weight: 500;
}

// As wide as the row, also below the tags and the value. The negative margin keeps this width out of the choice where the tags go.
.description {
    display: flow-root;
    width: 100cqi;
    margin-right: -100cqi;
}

// A tag beside the title is higher than that line, so it would almost touch the note below the value
@container (min-width: 500.02px) {
    .content:has(> .right) .description:has(> .note) {
        padding-top: 4px;
    }
}

.note {
    max-width: 60cqi;
    color: $color-gray-text;
    font-size: 13px;
    font-weight: 500;
    text-align: right;
}

// In the first line of the description, so it takes no room from the title
.description > .note {
    float: right;
    margin-left: 12px;
    line-height: 1.5;
    white-space: pre-line;
}

.value {
    margin-left: 12px;
    text-align: right;
    white-space: nowrap;

    &.note {
        overflow: hidden;
        text-overflow: ellipsis;
    }
}

.right {
    min-width: 0;
    // A tag is higher than the title line
    min-height: 24px;
    margin-top: -2px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
}

// On a phone, tags between the title and the value leave too little room for the title
@container (max-width: 500px) {
    .st-table-row-title[data-with-value] > .content {
        flex-flow: column nowrap;
        align-items: stretch;

        > .right {
            width: 100cqi;
        }
    }

    // Without a value or note, a tag can still be beside the title and almost touch the text below. The text is then narrower
    // than the row, by that tag and the gap.
    .st-table-row-title:not([data-with-value]) .description {
        padding-top: clamp(0px, 100cqi - 100% - 12px, 4px);
    }
}
</style>
