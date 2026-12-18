<template>
    <STFilterButton
        v-if="preferences.mode.value"
        size="small"
        :label="$t('Weergave')"
        icon="sliders"
        :active="!!grouping"
        :active-description="$t('Groepering actief')"
        aria-haspopup="dialog"
        :aria-expanded="open"
        @click="show"
    />
    <component
        :is="mobile ? STBottomSheet : STSheet"
        v-if="open && preferences.mode.value"
        v-bind="mobile ? { label: $t('Weergave') } : { open: true, anchor, title: $t('Weergave'), closeLabel: $t('Klaar'), variant: 'menu' }"
        @update:open="open = $event"
        @close="open = false"
        @keydown.esc="open = false"
    >
        <STMenu :title="$t('Weergave')" :submit-label="$t('Klaar')" @submit="open = false">
            <template #prefix>
                <div ref="settings" class="display-settings">
                    <STSegmentedControl
                        v-if="!mobile && hasListRow"
                        :items="['columns', 'list']"
                        :labels="[$t('Kolommen'), $t('Lijst')]"
                        :model-value="preferences.mode.value"
                        @update:model-value="preferences.setMode"
                    />
                    <div class="display-fields">
                        <template v-if="groups.length">
                            <label class="display-field">
                                <span>{{ $t('Groeperen op') }}</span>
                                <STDropdown :label="$t('Groeperen op')" width="full" :model-value="grouping?.column.id ?? ''" @update:model-value="setGroup">
                                    <option value="">{{ $t('Niet groeperen') }}</option>
                                    <option v-for="column in groups" :key="column.id" :value="column.id">{{ column.name }}</option>
                                </STDropdown>
                            </label>
                            <label class="display-field">
                                <span>{{ $t('Volgorde groepen') }}</span>
                                <STDropdown :label="$t('Volgorde groepen')" width="full" :disabled="!grouping" :model-value="grouping?.direction ?? ''" @update:model-value="setGroupDirection">
                                    <option v-if="!grouping" value="">–</option>
                                    <template v-else>
                                        <option v-for="(label, direction) in directions(grouping.column)" :key="direction" :value="direction">{{ label }}</option>
                                    </template>
                                </STDropdown>
                            </label>
                        </template>
                        <template v-if="sortable.length">
                            <label class="display-field">
                                <span>{{ $t('Sorteren op') }}</span>
                                <STDropdown :label="$t('Sorteren op')" width="full" :model-value="sortBy?.id" @update:model-value="setSort">
                                    <option v-for="column in sortable" :key="column.id" :value="column.id">{{ column.name }}</option>
                                </STDropdown>
                            </label>
                            <label v-if="sortBy" class="display-field">
                                <span>{{ $t('Volgorde rijen') }}</span>
                                <STDropdown :label="$t('Volgorde rijen')" width="full" :model-value="sortDirection" @update:model-value="setSortDirection">
                                    <option v-for="(label, direction) in directions(sortBy)" :key="direction" :value="direction">{{ label }}</option>
                                </STDropdown>
                            </label>
                        </template>
                    </div>
                </div>
            </template>
            <STMenuSection :title="list ? $t('Zichtbare gegevens') : $t('Kolommen')">
                <STMenuItem
                    v-for="column in fields"
                    :key="column.id"
                    :label="column.name"
                    check="checkbox"
                    :checked="visible.has(column.id)"
                    :disabled="!list && visible.size === 1 && visible.has(column.id)"
                    @click="toggle(column)"
                />
            </STMenuSection>
        </STMenu>
    </component>
</template>

<script lang="ts" setup generic="T">
import type { Column } from '#tables/classes/Column';
import type { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import { SortItemDirection } from '@stamhoofd/structures';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STSegmentedControl from '@stamhoofd/ui/inputs/STSegmentedControl.vue';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import STMenuSection from '@stamhoofd/ui/overlays/STMenuSection.vue';
import STSheet from '@stamhoofd/ui/overlays/STSheet.vue';
import { computed, ref, useTemplateRef, watch } from 'vue';

type Field = Column<T, any>;
const props = defineProps<{
    preferences: ReturnType<typeof useTableViewPreferences<T>>;
    columns: readonly Field[];
    /** Configurable fields in row order, excluding the fixed title. */
    listFields?: readonly Field[];
    mobile: boolean;
    hasListRow: boolean;
    /** Enable only when the table renders group headers. */
    allowGrouping?: boolean;
    sortBy: Field | undefined;
    sortDirection: SortItemDirection;
}>();
const emit = defineEmits<{ sort: [column: Field, direction: SortItemDirection] }>();

const open = ref(false);
const anchor = ref<HTMLElement>();
const settings = useTemplateRef('settings');
const list = computed(() => props.hasListRow && props.preferences.mode.value === 'list');
const ordered = computed(() => [...props.columns].sort((a, b) => a.index - b.index));
const fields = computed(() => list.value ? props.listFields ?? props.columns.filter(column => column.id !== 'name') : ordered.value);
const sortable = computed(() => ordered.value.filter(column => column.allowSorting));
const groups = computed(() => list.value && props.allowGrouping ? fields.value.filter(column => column.group) : []);
const grouping = computed(() => groups.value.length ? props.preferences.grouping.value : null);
const visible = computed(() => {
    const selected = list.value ? props.preferences.listColumns.value : props.columns.filter(column => column.enabled);
    return new Set(selected.map(column => column.id));
});

function show(event: MouseEvent) {
    anchor.value = event.currentTarget as HTMLElement;
    open.value = true;
}

watch(open, (shown) => {
    if (props.mobile) {
        if (shown) {
            settings.value?.querySelector<HTMLElement>('select:enabled')?.focus();
        } else {
            anchor.value?.focus();
        }
    }
}, { flush: 'post' });

function toggle(column: Field) {
    if (!list.value) {
        column.enabled = !column.enabled;
        return;
    }
    const selected = props.preferences.listColumns.value;
    props.preferences.setListColumns(visible.value.has(column.id) ? selected.filter(field => field.id !== column.id) : [...selected, column]);
}

function setGroup(id: string) {
    const column = groups.value.find(field => field.id === id);
    props.preferences.setGrouping(column ? { column, direction: SortItemDirection.ASC } : null);
}

function setGroupDirection(direction: SortItemDirection) {
    if (grouping.value) {
        props.preferences.setGrouping({ column: grouping.value.column, direction });
    }
}

function setSort(id: string) {
    const column = sortable.value.find(field => field.id === id);
    if (column) {
        emit('sort', column, props.sortDirection);
    }
}

function setSortDirection(direction: SortItemDirection) {
    if (props.sortBy) {
        emit('sort', props.sortBy, direction);
    }
}

function directions(column: Field) {
    switch (column.id) {
        case 'createdAt':
        case 'updatedAt':
        case 'validAt':
            return { ASC: $t('Oudste eerst'), DESC: $t('Nieuwste eerst') };
        case 'timeSlotDate':
        case 'timeSlotTime':
            return { ASC: $t('Vroegste eerst'), DESC: $t('Laatste eerst') };
        case 'number':
        case 'totalPrice':
        case 'openBalance':
        case 'amount':
            return { ASC: $t('Laagste eerst'), DESC: $t('Hoogste eerst') };
        case 'name':
        case 'email':
            return { ASC: $t('A tot Z'), DESC: $t('Z tot A') };
        default:
            return { ASC: $t('Oplopend'), DESC: $t('Aflopend') };
    }
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.display-settings {
    display: grid;
    gap: 8px;
    padding: 8px 14px;
    border-bottom: $border-width-thin solid $color-border-lighter;

    .display-fields {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
    }

    .display-field {
        min-width: 0;

        > span:first-child {
            display: block;
            margin-bottom: 2px;
            color: $color-gray-1;
            font-size: 12px;
            font-weight: $font-weight-medium;
            line-height: 16px;
        }
    }
}

</style>
