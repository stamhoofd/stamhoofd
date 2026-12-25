<template>
    <STTableRowTitle :title="title" :monospace="listRow.monospace" :suffix="content.suffix" :value="content.value" :note="content.note">
        <template v-if="content.titleIcons?.length" #suffix>
            <STThumbnailStack size="medium">
                <TableListThumbnail v-for="{ icon, label } of content.titleIcons" :key="label" :icon="icon" :label="label" variant="gray" filled />
            </STThumbnailStack>
        </template>
        <template v-if="content.facts.length || content.details.length || content.rest.length" #description>
            <STFactLine v-if="content.facts.length" :facts="content.facts" />
            <STSecondaryText v-for="(detail, index) of content.details" :key="index" v-bind="detail" />
            <STFactLine v-if="content.rest.length" :facts="content.rest" />
        </template>
        <template v-if="content.pills.length" #right>
            <STTag v-for="(pill, index) of content.pills" :key="index" v-tooltip="pill.iconLabel && pill.iconLabel + ' · ' + pill.label" :class="{ labelled: pill.iconLabel }" v-bind="pill" />
        </template>
    </STTableRowTitle>
</template>

<script lang="ts" setup generic="Row">
import type { Column } from '#tables/classes/Column';
import { ListRowFields, type ListRow, type ListRowFact } from '#tables/classes/ListRow';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import STFactLine from '@stamhoofd/ui/typography/STFactLine.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STThumbnailStack from '@stamhoofd/ui/typography/STThumbnailStack.vue';
import { computed } from 'vue';
import TableListThumbnail from './TableListThumbnail.vue';

const props = defineProps<{
    row: Row;
    /** The fields the user chose. */
    columns: readonly Column<Row, any>[];
    listRow: ListRow<Row>;
}>();

const title = computed(() => props.listRow.getTitle(props.row));
const content = computed(() => {
    const { row, columns, listRow } = props;
    const fields = new ListRowFields(row, columns);
    if (listRow.thumbnail?.field) {
        fields.has(listRow.thumbnail.field);
    }
    fields.skip(listRow.titleFields ?? [], title.value);
    const { facts = [], details = [], pills = [], ...content } = listRow.getContent(row, fields);
    return {
        ...content,
        facts: getVisibleFacts(facts),
        details: details.filter(detail => detail.label),
        pills: pills.filter(pill => !!pill),
        rest: getVisibleFacts(fields.rest()),
    };
});

function getVisibleFacts(facts: (string | ListRowFact)[]): ListRowFact[] {
    return facts.map(fact => typeof fact === 'string' ? { value: fact } : fact).filter(fact => fact.value);
}
</script>

<style scoped lang="scss">
// Above the button of the row, for the tooltip. STTableRow passes a click on.
.labelled {
    position: relative;
    z-index: 1;
    cursor: pointer;
}
</style>
