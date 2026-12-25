<template>
    <STTableRowTitle :title="title" :suffix="content.suffix" :value="content.value">
        <template v-if="content.titleIcons?.length" #suffix>
            <STThumbnailStack size="medium">
                <TableListThumbnail v-for="{ icon, label } of content.titleIcons" :key="label" :icon="icon" :label="label" variant="gray" filled />
            </STThumbnailStack>
        </template>
        <template v-if="content.lines.length" #description>
            <STFactLine v-for="(facts, index) of content.lines" :key="index" :facts="facts" />
        </template>
        <template v-if="content.pills?.length" #right>
            <STTag v-for="pill of content.pills" :key="pill.label" v-bind="pill" />
        </template>
    </STTableRowTitle>
</template>

<script lang="ts" setup generic="Row">
import type { Column } from '#tables/classes/Column';
import { ListRowFields, type ListRow, type ListRowFact } from '#tables/classes/ListRow';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import STFactLine from '@stamhoofd/ui/typography/STFactLine.vue';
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
    const { facts = [], ...content } = listRow.getContent(row, fields);
    // A name that is also the title adds nothing
    const rest = fields.rest().filter(fact => fact.value !== title.value);
    return { ...content, lines: [facts, rest].map(getVisibleFacts).filter(line => line.length) };
});

function getVisibleFacts(facts: (string | ListRowFact)[]): ListRowFact[] {
    return facts.map(fact => typeof fact === 'string' ? { value: fact } : fact).filter(fact => fact.value);
}
</script>
