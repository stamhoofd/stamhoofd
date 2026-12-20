<template>
    <STFilterButton
        v-if="preferences.mode.value"
        :label="$t('%1Zb')"
        icon="sliders"
        :active="!!grouping"
        :active-description="$t('Groepering actief')"
        aria-haspopup="dialog"
        :aria-expanded="open"
        @click="show"
    />
    <STSheet
        v-if="open && preferences.mode.value"
        v-model:open="open"
        :anchor="anchor"
        :title="$t('%1Zb')"
        :close-label="$t('%9b')"
        variant="menu"
        @keydown.esc.stop.prevent="open = false"
    >
        <STMenu disable-pop :label="$t('%1Zb')">
            <template #prefix>
                <div ref="settings" class="display-settings">
                    <STSegmentedControl
                        v-if="!mobile && hasListRow"
                        size="small"
                        :items="['columns', 'list']"
                        :labels="[$t('%Zv9'), $t('%aG2')]"
                        :model-value="preferences.mode.value"
                        @update:model-value="preferences.setMode"
                    />
                    <div class="display-fields">
                        <template v-if="groupable.length">
                            <label class="display-field">
                                <span>{{ $t('Groeperen op') }}</span>
                                <STDropdown :label="$t('Groeperen op')" width="full" :disabled="!list" :model-value="grouping?.column.id ?? ''" @update:model-value="setGroup">
                                    <option value="">{{ $t('Niet groeperen') }}</option>
                                    <option v-for="column in groupable" :key="column.id" :value="column.id">{{ column.name }}</option>
                                </STDropdown>
                            </label>
                            <label class="display-field">
                                <span>{{ $t('Volgorde groepen') }}</span>
                                <STDropdown :label="$t('Volgorde groepen')" width="full" :disabled="!grouping" :model-value="grouping?.direction ?? ''" @update:model-value="setGroupDirection">
                                    <template v-if="grouping">
                                        <option v-for="(label, direction) in groupDirections(grouping.column)" :key="direction" :value="direction">{{ label }}</option>
                                    </template>
                                    <option v-else value="">–</option>
                                </STDropdown>
                            </label>
                        </template>
                        <template v-if="sortable.length">
                            <label class="display-field">
                                <span>{{ $t('%aEv') }}</span>
                                <STDropdown :label="$t('%aEv')" width="full" :model-value="sortBy?.id" @update:model-value="setSort">
                                    <option v-for="column in sortable" :key="column.id" :value="column.id">{{ column.name }}</option>
                                </STDropdown>
                            </label>
                            <label v-if="sortBy" class="display-field">
                                <span>{{ $t('%aF5') }}</span>
                                <STDropdown :label="$t('%aF5')" width="full" :model-value="sortDirection" @update:model-value="setSortDirection">
                                    <option v-for="(label, direction) in directions(sortBy)" :key="direction" :value="direction">{{ label }}</option>
                                </STDropdown>
                            </label>
                        </template>
                    </div>
                </div>
            </template>
            <STMenuSection :title="list ? $t('%yK') : $t('%Zv9')">
                <STMenuItem
                    v-for="(column, index) in fields"
                    :key="list ? column.id : index"
                    :label="column.name"
                    :count="fieldNumbers.get(column)"
                    :aria-label="fieldLabel(column)"
                    check="checkbox"
                    :checked="list ? visibleListIds.has(column.id) : column.enabled"
                    :disabled="!list && column.enabled && enabledCount === 1"
                    @click="toggle(column)"
                />
            </STMenuSection>
        </STMenu>
    </STSheet>
</template>

<script lang="ts" setup generic="T">
import type { Column } from '#tables/classes/Column';
import type { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import { SortItemDirection } from '@stamhoofd/structures';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STSegmentedControl from '@stamhoofd/ui/inputs/STSegmentedControl.vue';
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
const groupable = computed(() => (props.listFields ?? props.columns).filter(column => column.group));
const grouping = computed(() => list.value ? props.preferences.grouping.value : null);
const sortable = computed(() => ordered.value.filter(column => column.allowSorting));
const visibleListIds = computed(() => new Set(props.preferences.listColumns.value.map(column => column.id)));
const enabledCount = computed(() => props.columns.filter(column => column.enabled).length);

const fieldNumbers = computed(() => {
    // Match the same field across layouts, even when columns have been reordered.
    // Legacy questions can also share an ID within one layout.
    const groups = new Map<string, Field[][]>();
    const duplicates = new Set<string>();
    for (const columns of [props.columns, props.listFields ?? []]) {
        const used = new Set<Field[]>();
        const names = new Set<string>();
        for (const field of columns) {
            const name = field.name.trim().replace(/\s+/g, ' ');
            if (names.has(name)) {
                duplicates.add(name);
            }
            names.add(name);

            const group = groups.get(name) ?? [];
            const same = group.find(entry => entry[0].id === field.id && !used.has(entry));
            const entry = same ?? [];
            if (!same) {
                group.push(entry);
                groups.set(name, group);
            }
            entry.push(field);
            used.add(entry);
        }
    }

    const numbers = new Map<Field, number>();
    for (const name of duplicates) {
        let number = 1;
        for (const fields of groups.get(name)!) {
            while (groups.has(numberedLabel(name, number))) {
                number++;
            }
            for (const field of fields) {
                numbers.set(field, number);
            }
            number++;
        }
    }
    return numbers;
});

function numberedLabel(name: string, index: number) {
    return name + ' ' + $t('%aFC', { index });
}

function fieldLabel(column: Field) {
    const number = fieldNumbers.value.get(column);
    return number ? numberedLabel(column.name, number) : column.name;
}

function show(event: MouseEvent) {
    anchor.value = event.currentTarget as HTMLElement;
    open.value = true;
}

watch(open, (shown) => {
    if (!shown) {
        anchor.value?.focus();
    } else if (props.mobile) {
        settings.value?.querySelector<HTMLElement>('select:enabled')?.focus();
    }
}, { flush: 'post' });

function toggle(column: Field) {
    if (!list.value) {
        column.width = null;
        column.renderWidth = null;
        column.enabled = !column.enabled;
        return;
    }
    const selected = props.preferences.listColumns.value;
    props.preferences.setListColumns(visibleListIds.value.has(column.id) ? selected.filter(field => field.id !== column.id) : [...selected, column]);
}

function setGroup(id: string) {
    const column = groupable.value.find(field => field.id === id);
    props.preferences.setGrouping(column ? { column, direction: SortItemDirection.ASC } : null);
}

function setGroupDirection(direction: SortItemDirection) {
    if (grouping.value) {
        props.preferences.setGrouping({ column: grouping.value.column, direction });
    }
}

function groupDirections(column: Field) {
    switch (column.id) {
        case 'status':
            return { ASC: $t('Nieuw eerst'), DESC: $t('Geannuleerd eerst') };
        case 'checkoutMethod':
        case 'paymentMethod':
            return { ASC: $t('A tot Z'), DESC: $t('Z tot A') };
        default:
            return directions(column);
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
            return { ASC: $t('%aF8'), DESC: $t('%aGU') };
        case 'timeSlot':
        case 'timeSlotDate':
        case 'timeSlotTime':
            return { ASC: $t('%aFq'), DESC: $t('%aEn') };
        case 'number':
        case 'totalPrice':
        case 'openBalance':
        case 'amount':
            return { ASC: $t('%aGH'), DESC: $t('%aGI') };
        case 'name':
        case 'email':
            return { ASC: $t('%aEr'), DESC: $t('%aG6') };
        default:
            return { ASC: $t('%aGo'), DESC: $t('%aGV') };
    }
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.display-settings {
    display: grid;
    gap: 12px;
    padding: 8px 14px;
    border-bottom: $border-width-thin solid $color-border-lighter;

    &:has(> [role='radiogroup']) {
        padding-top: 14px;
    }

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
