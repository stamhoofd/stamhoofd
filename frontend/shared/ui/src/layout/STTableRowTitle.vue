<template>
    <div class="st-table-row-title">
        <slot name="left" />
        <div class="text">
            <div class="title" :title="suffix ? `${title} ${suffix}` : title">
                <strong>{{ title }}</strong>
                <span v-if="suffix" class="suffix">{{ suffix }}</span>
            </div>
            <slot name="description" />
        </div>
        <div v-if="$slots.description" class="side">
            <strong v-if="value" class="value">{{ value }}</strong>
            <div v-if="$slots.right" class="tags">
                <slot name="right" />
            </div>
        </div>
        <template v-else>
            <div v-if="$slots.right" class="context-slot">
                <slot name="right" />
            </div>
            <strong v-if="value" class="value">{{ value }}</strong>
        </template>
    </div>
</template>

<script setup lang="ts">
defineProps<{
    title: string;
    /** Secondary text immediately following the title. */
    suffix?: string;
    /** Short, right-aligned text such as a count or formatted amount. */
    value?: string;
}>();

defineSlots<{
    /** A decorative thumbnail before the title. */
    left?: () => unknown;
    /**
     * Secondary text below the title, beside the thumbnail, for a compact row of two lines. The tags in #right then
     * move below the value where there is no room next to it.
     */
    description?: () => unknown;
    /** Optional context before the value. */
    right?: () => unknown;
}>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-table-row-title {
    min-width: 0;
    display: flex;
    align-items: center;
    container-type: inline-size;
    flex-wrap: wrap;
    gap: 2px 12px;
    color: $color-dark;
    font-size: 14px;
    line-height: 1.4;
    font-variant-numeric: tabular-nums;

    strong {
        font-weight: 600;
    }
}

.text {
    flex: 1;
    min-width: min(45%, 100px);
    display: grid;
    grid-template-columns: minmax(0, 1fr);
}

.title {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 0 5px;

    strong {
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
}

.suffix {
    flex-shrink: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
    color: $color-gray-1;
    font-size: 13px;
    font-weight: 500;
}

.side {
    max-width: 50%;
    display: flex;
    flex-direction: row-reverse;
    align-items: center;
    gap: 4px 12px;

    @container (max-width: 500px) {
        flex-direction: column;
        align-items: flex-end;
    }
}

.tags {
    min-width: 0;
    max-width: 100%;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 5px;
}

.context-slot {
    max-width: 100%;

    @container (max-width: 310px) {
        order: 1;
        flex-basis: 100%;
    }
}

.value {
    max-width: 100%;
    margin-left: auto;
    text-align: right;
    overflow-wrap: anywhere;
}
</style>
