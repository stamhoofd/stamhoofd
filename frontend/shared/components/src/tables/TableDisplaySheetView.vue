<template>
    <STMenu ref="menu" :title="title" :label="$t('%1Zb')">
        <template #prefix>
            <div class="display-settings">
                <STSegmentedControl
                    v-if="!display.mobile && display.hasListRow"
                    :items="['columns', 'list']"
                    :labels="[$t('%Zv9'), $t('%aG2')]"
                    :model-value="display.preferences.mode.value"
                    @update:model-value="display.preferences.setMode"
                />
                <div v-if="groupable.length" class="display-fields">
                    <STInputBox v-slot="{ id }" :label="$t('Groeperen op')" width="full">
                        <STDropdown :id="id" width="full" :disabled="!list" :model-value="grouping?.column.id ?? ''" @update:model-value="setGroup">
                            <option value="">
                                {{ $t('Niet groeperen') }}
                            </option>
                            <option v-for="column in groupable" :key="column.id" :value="column.id">
                                {{ column.group?.menuLabel ?? column.name }}
                            </option>
                        </STDropdown>
                    </STInputBox>
                    <STInputBox v-slot="{ id }" :label="$t('Volgorde groepen')" width="full">
                        <STDropdown :id="id" width="full" :disabled="!grouping" :model-value="grouping?.direction ?? ''" @update:model-value="setGroupDirection">
                            <template v-if="grouping">
                                <option v-for="(label, direction) in groupDirections(grouping.column)" :key="direction" :value="direction">
                                    {{ label }}
                                </option>
                            </template>
                            <option v-else value="">
                                –
                            </option>
                        </STDropdown>
                    </STInputBox>
                </div>
                <div v-if="sortable.length" class="display-fields">
                    <STInputBox v-slot="{ id }" :label="$t('%aEv')" width="full">
                        <STDropdown :id="id" width="full" :model-value="display.sortBy?.id" @update:model-value="setSort">
                            <option v-for="column in sortable" :key="column.id" :value="column.id">
                                {{ column.name }}
                            </option>
                        </STDropdown>
                    </STInputBox>
                    <STInputBox v-if="display.sortBy" v-slot="{ id }" :label="$t('%aF5')" width="full">
                        <STDropdown :id="id" width="full" :model-value="display.sortDirection" @update:model-value="setSortDirection">
                            <option v-for="(label, direction) in directions(display.sortBy)" :key="direction" :value="direction">
                                {{ label }}
                            </option>
                        </STDropdown>
                    </STInputBox>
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
</template>

<script lang="ts" setup generic="T">
import type { Column } from '#tables/classes/Column';
import { SortItemDirection } from '@stamhoofd/structures';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STSegmentedControl from '@stamhoofd/ui/inputs/STSegmentedControl.vue';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import STMenuSection from '@stamhoofd/ui/overlays/STMenuSection.vue';
import { computed, onMounted, useTemplateRef } from 'vue';
import type { TableDisplay } from './useTableDisplaySheet';

type Field = Column<T, any>;

/**
 * The display settings of a table: list or columns, the order of the rows and the visible fields (see
 * useTableDisplaySheet). A choice applies right away.
 */
const props = defineProps<{
    /** The live state of the table, so the settings follow it while the sheet is open. */
    display: TableDisplay<T>;
    sortHandler: (column: Field, direction: SortItemDirection) => void;
    /** Shown above the settings, for the bottom sheet on a phone. */
    title?: string;
}>();

const menu = useTemplateRef('menu');
const list = computed(() => props.display.hasListRow && props.display.preferences.mode.value === 'list');
const ordered = computed(() => [...props.display.columns].sort((a, b) => a.index - b.index));
const fields = computed(() => list.value ? props.display.listFields ?? props.display.columns.filter(column => column.id !== 'name') : ordered.value);
const groupable = computed(() => (props.display.listFields ?? props.display.columns).filter(column => column.group));
const grouping = computed(() => list.value ? props.display.preferences.grouping.value : null);
const sortable = computed(() => ordered.value.filter(column => column.allowSorting));
const visibleListIds = computed(() => new Set(props.display.preferences.listColumns.value.map(column => column.id)));
const enabledCount = computed(() => props.display.columns.filter(column => column.enabled).length);

const fieldNumbers = computed(() => {
    // Match the same field across layouts, even when columns have been reordered.
    // Legacy questions can also share an ID within one layout.
    const groups = new Map<string, Field[][]>();
    const duplicates = new Set<string>();
    for (const columns of [props.display.columns, props.display.listFields ?? []]) {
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

// The keys work in the list as soon as it opens. STMenu only does this itself without settings above its list.
onMounted(() => {
    (menu.value?.$el as HTMLElement | undefined)?.querySelector<HTMLElement>('[role="listbox"]')?.focus({ preventScroll: true });
});

function toggle(column: Field) {
    if (!list.value) {
        column.width = null;
        column.renderWidth = null;
        column.enabled = !column.enabled;
        return;
    }
    const selected = props.display.preferences.listColumns.value;
    props.display.preferences.setListColumns(visibleListIds.value.has(column.id) ? selected.filter(field => field.id !== column.id) : [...selected, column]);
}

function setGroup(id: string) {
    const column = groupable.value.find(field => field.id === id);
    props.display.preferences.setGrouping(column ? { column, direction: SortItemDirection.ASC } : null);
}

function setGroupDirection(direction: SortItemDirection) {
    if (grouping.value) {
        props.display.preferences.setGrouping({ column: grouping.value.column, direction });
    }
}

function groupDirections(column: Field) {
    return column.group?.getDirectionLabels?.() ?? directions(column);
}

function setSort(id: string) {
    const column = sortable.value.find(field => field.id === id);
    if (column) {
        props.sortHandler(column, props.display.sortDirection);
    }
}

function setSortDirection(direction: SortItemDirection) {
    if (props.display.sortBy) {
        props.sortHandler(props.display.sortBy, direction);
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
    // Keep the list of visible fields reachable when long choices wrap onto separate rows.
    max-height: calc(60 * var(--vh, 1vh));
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 8px 14px;
    border-bottom: $border-width-thin solid $color-border-lighter;

    &:has(> [role='radiogroup']) {
        padding-top: 20px;
    }
}

.display-fields {
    display: flex;
    flex-wrap: wrap;
    column-gap: 10px;

    > * {
        flex: 1 1 max-content;
        // Two fit in the desktop menu, with room for a border that browser zoom rounds up.
        min-width: min(100%, 178px);
    }
}
</style>
