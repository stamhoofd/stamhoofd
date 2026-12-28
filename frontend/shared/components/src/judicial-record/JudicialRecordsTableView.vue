<template>
    <ModernTableView
        :table-object-fetcher="tableObjectFetcher"
        :filter-builders="filterBuilders"
        :title="$t('%aEI')"
        column-configuration-id="judicial-records"
        :default-filter="defaultFilter"
        :default-sort-column="allColumns[2]"
        :all-columns="allColumns"
        :list-fields="listFields"
        :list-row="judicialRecordListRow"
        default-view="columns"
        :prefix-column="allColumns[0]"
        :estimated-rows="30"
        :route
    >
        <template #empty>
            {{ $t('%aDB') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import type { PlatformMember, StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker, JudicialRecordHelper, JudicialRecordReviewDecision, JudicialRecordReviewedBy } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { useJudicialRecordsObjectFetcher } from '#fetchers/useJudicialRecordsObjectFetcher.ts';
import { DateFilterBuilder } from '#filters/DateUIFilter.ts';
import { GroupUIFilterBuilder } from '#filters/GroupUIFilter.ts';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '#filters/MultipleChoiceUIFilter.ts';
import type { UIFilterBuilders } from '#filters/UIFilter.ts';
import { Column } from '#tables/classes/Column.ts';
import { useTableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import ModernTableView from '#tables/ModernTableView.vue';
import { judicialRecordListRow } from './judicialRecordListRow';
import { JudicialRecordReviewSession } from './JudicialRecordReviewSession';

type ObjectType = PlatformMember;

const tableObjectFetcher = useTableObjectFetcher<ObjectType>(useJudicialRecordsObjectFetcher());

/** What a reviewer comes here for. Removing it shows the extracts that were decided, with who decided and when. */
const defaultFilter: StamhoofdFilter = {
    reviewDecision: { $in: [JudicialRecordReviewDecision.UnderReview] },
};

const filterBuilders = ((): UIFilterBuilders => {
    const all: UIFilterBuilders = [
        new MultipleChoiceFilterBuilder({
            name: $t('%1JM'),
            icon: 'flag',
            options: Object.values(JudicialRecordReviewDecision).map((decision) => {
                return new MultipleChoiceUIFilterOption(JudicialRecordHelper.getReviewDecisionName(decision), decision);
            }),
            wrapper: {
                reviewDecision: {
                    $in: FilterWrapperMarker,
                },
            },
        }),
        new DateFilterBuilder({
            name: $t('%aAT'),
            icon: 'calendar',
            key: 'createdAt',
        }),
        new DateFilterBuilder({
            name: $t('%aEA'),
            icon: 'calendar',
            key: 'reviewedAt',
        }),
    ];

    const root = new GroupUIFilterBuilder({ icon: 'category', builders: all });
    return [root, ...root.builders];
})();

function getDecisionStyle(decision: JudicialRecordReviewDecision | null): string {
    switch (decision) {
        case JudicialRecordReviewDecision.UnderReview:
            return 'warn';
        case JudicialRecordReviewDecision.Ok:
            return 'success';
        case JudicialRecordReviewDecision.TemporarilyRejected:
            return 'secundary';
        case null:
            return 'gray';
    }
}

/** The name of the reviewer, or that it was the automatic checks, which leave no reviewer behind. */
function getReviewer(member: ObjectType): string {
    const record = member.patchedMember.judicialRecord;

    if (!record || record.reviewedAt === null) {
        return '';
    }

    if (record.reviewDetails?.name) {
        return record.reviewDetails.name;
    }

    return record.reviewedBy === null ? '' : JudicialRecordHelper.getReviewedByName(record.reviewedBy ?? JudicialRecordReviewedBy.Automatic);
}

const allColumns: Column<ObjectType, any>[] = [
    new Column<ObjectType, string>({
        id: 'name',
        name: $t('%1Os'),
        getValue: member => member.patchedMember.details.name,
        minimumWidth: 100,
        recommendedWidth: 200,
        grow: true,
    }),
    new Column<ObjectType, JudicialRecordReviewDecision | null>({
        id: 'reviewDecision',
        name: $t('%1JM'),
        getValue: member => member.patchedMember.judicialRecord?.reviewDecision ?? null,
        format: decision => decision === null ? '' : JudicialRecordHelper.getReviewDecisionName(decision),
        getStyle: getDecisionStyle,
        minimumWidth: 100,
        recommendedWidth: 180,
    }),
    new Column<ObjectType, Date | null>({
        id: 'createdAt',
        name: $t('%aAT'),
        getValue: member => member.patchedMember.judicialRecord?.deliveredAt ?? null,
        format: date => date ? Formatter.date(date, true) : '',
        minimumWidth: 80,
        recommendedWidth: 160,
    }),
    new Column<ObjectType, Date | null>({
        id: 'reviewedAt',
        name: $t('%aEA'),
        getValue: member => member.patchedMember.judicialRecord?.reviewedAt ?? null,
        format: date => date ? Formatter.date(date, true) : $t('%aEK'),
        getStyle: date => date ? '' : 'gray',
        minimumWidth: 80,
        recommendedWidth: 160,
    }),
    new Column<ObjectType, string>({
        id: 'reviewedBy',
        name: $t('%aAj'),
        allowSorting: false,
        getValue: getReviewer,
        minimumWidth: 100,
        recommendedWidth: 200,
    }),
];

const listFields = allColumns.filter(column => column.id !== 'name');

const session = new JudicialRecordReviewSession(() => tableObjectFetcher.reset(true, true));

const route = {
    component: async () => (await import('./JudicialRecordReviewView.vue')).default,
    objectKey: 'member',
    getProperties: () => ({ session }),
};
</script>
