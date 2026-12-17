<template>
    <div class="st-list-item-summary">
        <div class="heading">
            <div class="title" :title="suffix ? `${title} ${suffix}` : title">
                <strong>{{ title }}</strong>
                <span v-if="suffix" class="suffix">{{ suffix }}</span>
            </div>
            <slot name="right" />
            <strong v-if="value" class="value">{{ value }}</strong>
        </div>
        <slot />
        <div v-if="$slots.footer" class="footer">
            <slot name="footer" />
        </div>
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
    /** Optional context before the value. */
    right?: () => unknown;
    /** Stacked detail lines below the heading. */
    default?: () => unknown;
    /** Wrapping metadata, typically STTag components. */
    footer?: () => unknown;
}>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-list-item-summary {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 5px;
    min-width: 0;
    text-align: left;
}

.heading {
    display: flex;
    align-items: center;
    gap: 12px;
    color: $color-dark;
    font-size: 14px;
    line-height: 1.4;
    font-variant-numeric: tabular-nums;

    strong {
        font-weight: 600;
    }
}

.title {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.suffix {
    padding-left: 5px;
    color: $color-gray-1;
    font-size: 13px;
    font-weight: 500;
}

.value {
    text-align: right;
    overflow-wrap: anywhere;
}

.footer {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
}
</style>
