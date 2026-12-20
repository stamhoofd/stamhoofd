<template>
    <STTableRowTitle :title="member.name.trim() || $t('Lid')" :suffix="fields.number" :value="fields.age" />
    <STSecondaryText v-if="fields.group" icon="group" :label="fields.group" />
    <STSecondaryText v-if="fields.registration" icon="calendar" :label="fields.registration" />
    <STSecondaryText v-for="detail in fields.details" :key="detail.id" :label="detail.label" />
    <STTableRowFooter v-if="fields.tags.length">
        <STTag v-for="tag in fields.tags" :key="tag.id" :icon="tag.icon" :variant="tag.variant" :label="tag.label" />
    </STTableRowFooter>
</template>

<script lang="ts" setup generic="Row extends PlatformMember | PlatformRegistration">
import type { Column } from '#tables/classes/Column';
import { PlatformMember, type PlatformRegistration } from '@stamhoofd/structures';
import STTableRowFooter from '@stamhoofd/ui/layout/STTableRowFooter.vue';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

const props = defineProps<{
    row: Row;
    columns: readonly Column<Row, any>[];
}>();

const member = computed(() => props.row.member instanceof PlatformMember ? props.row.member.member : props.row.member);

function tagVariant(style?: string): IconVariant | undefined {
    switch (style) {
        case 'success':
        case 'error':
            return style;
        case 'warn':
            return 'warning';
        case 'secundary':
            return 'secondary';
    }
}

// Tags truncate at narrow widths. Leave room for longer details to wrap.
const tagFields = new Set([
    'birthDay', 'language', 'membership', 'price', 'toPay',
    'registrationCachedBalance.price', 'registrationCachedBalance.toPay', 'memberCachedBalance.amountOpen',
]);

const fields = computed(() => {
    const { row, columns } = props;
    const details: { id: string; label: string }[] = [];
    const tags: { id: string; label: string; icon: string; variant?: IconVariant }[] = [];
    const result = { number: '', age: '', group: '', registration: '', details, tags };
    for (const column of columns) {
        const id = column.id;
        const key = id.replace(/^member\./, '');
        if (key === 'age') {
            const age = member.value.details.age;
            result.age = age === null ? '' : Formatter.integer(age) + ' ' + $t('%Hp');
            continue;
        }
        const field = column.getListField(row);
        if (!field) {
            continue;
        }
        const value = field.label;
        const label = column.name + ': ' + value;
        if (key === 'memberNumber') {
            result.number = '#' + value;
        } else if (id === 'group.name') {
            result.group = value;
        } else if (id === 'registeredAt' || id === 'lastRegisteredAt') {
            result.registration = label;
        } else if (!tagFields.has(key)) {
            details.push({ id, label });
        } else {
            tags.push({ id, label, icon: column.icon ?? 'label', variant: tagVariant(field.style) });
        }
    }
    return result;
});
</script>
