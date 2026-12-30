<template>
    <STList>
        <STListItem v-for="row of rows" :key="row.person.id" left-align="center" selectable data-testid="attendance-totals" @click="$emit('select', row.person.id)">
            <template #left>
                <AttendanceThumbnail :person="row.person" />
            </template>
            <div class="row">
                <div class="name">
                    <STListItemTitle :title="`${row.person.firstName} ${row.person.lastName}`" />
                    <STSecondaryText :label="row.description" />
                </div>
                <STProportionLine class="line" :items="row.items" />
                <div v-if="row.total" class="percentages">
                    <span v-for="item of row.items" :key="item.key" class="percentage" :data-key="item.key">
                        <STStatusIcon :icon="item.icon" :variant="item.variant" size="small" />
                        <span>{{ item.percentage }}% <span class="label">{{ item.label }}</span></span>
                    </span>
                </div>
            </div>
        </STListItem>
    </STList>
</template>

<script setup lang="ts">
import type { Image } from '@stamhoofd/structures';
import type { AttendanceTotals } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import STProportionLine from '@stamhoofd/ui/feedback/STProportionLine.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STStatusIcon from '@stamhoofd/ui/typography/STStatusIcon.vue';
import { computed } from 'vue';
import { getResultStatus } from './attendanceStatus.ts';
import AttendanceThumbnail from './AttendanceThumbnail.vue';

const props = defineProps<{
    people: { id: string; firstName: string; lastName: string; picture: Image | null }[];
    totals: Map<string, AttendanceTotals>;
}>();

defineEmits<{
    /** Someone clicked the member with this id. */
    select: [id: string];
}>();

const parts = [
    { key: 'present', label: $t('aanwezig'), ...getLook(AttendanceResult.Present) },
    { key: 'excused', label: $t('verontschuldigd'), ...getLook(AttendanceResult.Excused) },
    { key: 'absent', label: $t('afwezig'), ...getLook(AttendanceResult.Absent) },
] as const;

function getLook(result: AttendanceResult) {
    const { icon, variant } = getResultStatus(result);
    return { icon, variant };
}

/** Without totals, the administrator has no access to the attendance of this member. */
function getDescription(totals: AttendanceTotals | undefined) {
    if (!totals) {
        return $t('Geen toegang tot de aanwezigheden');
    }
    return totals.total
        ? $t('{count} van de {total} keer', { count: totals.present.toString(), total: totals.total.toString() })
        : $t('Nog niets opgenomen');
}

const rows = computed(() => props.people.map((person) => {
    const totals = props.totals.get(person.id);
    const total = totals?.total ?? 0;
    return {
        person,
        total,
        description: getDescription(totals),
        items: parts.map((part) => {
            const value = totals?.[part.key] ?? 0;
            return { ...part, value, percentage: total ? Math.round(value / total * 100) : 0 };
        }),
    };
}));
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px 16px;
}

.name {
    min-width: 0;
}

.line {
    grid-row: 2;
    grid-column: 1 / -1;
}

.percentages {
    display: flex;
    grid-row: 1;
    grid-column: 2;
    gap: 6px;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.percentage {
    display: flex;
    align-items: center;
    gap: 4px;
    // As wide as 100%, so the percentages of all rows are below each other
    width: 54px;
}

.label {
    color: $color-gray-text;
}

@media (max-width: 799px) {
    .label {
        display: none;
    }
}

// Everything on one line, with the bars and percentages below each other
@media (min-width: 800px) {
    .row {
        grid-template-columns: 200px minmax(0, 1fr) auto;
        gap: 24px;
    }

    .line {
        grid-row: 1;
        grid-column: 2;
    }

    .percentages {
        grid-column: 3;
        gap: 12px;
    }

    .percentage {
        width: 118px;

        &[data-key='excused'] {
            width: 150px;
        }
    }
}
</style>
