<template>
    <div class="container">
        <STDefinitionList :aria-label="$t('%YI')">
            <STDefinitionListItem :label="$t('%1PM')" :value="platformMembership.member.name" selectable @click="showMember(platformMembership.memberId)" />
            <STDefinitionListItem v-for="row in rows" :key="row.id" :label="row.label" :value="row.value" :placeholder="row.placeholder" :copyable="row.id === 'organization.name'" />
        </STDefinitionList>

        <STSeparator />
        <STTitle :level="2">
            {{ $t('Technisch') }}
        </STTitle>
        <STDefinitionList>
            <STDefinitionListItem v-for="row in technicalRows" :key="row.id" :label="row.label" :value="row.value" copyable />
        </STDefinitionList>
    </div>
</template>

<script setup lang="ts">
import type { PlatformMembership } from '@stamhoofd/structures';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed } from 'vue';
import { useShowMember } from '#members/hooks/useShowMember.ts';
import { useGetPlatformMembershipColumns } from './classes/PlatformMembershipColumns';

const props = defineProps<{
    platformMembership: PlatformMembership;
}>();

const columns = useGetPlatformMembershipColumns();
const showMember = useShowMember();

/**
 * Simple list with data (will not be used frequently). Can be improved in the future if necessary.
 */
const allRows = computed(() => {
    return columns
        .filter(column => !column.id.startsWith('member.'))
        .map((column) => {
            const text = column.getFormattedValue(props.platformMembership);
            const hasValue = !!column.getListField(props.platformMembership);
            return {
                id: column.id,
                label: column.name,
                value: hasValue ? text : null,
                placeholder: hasValue ? undefined : text,
            };
        });
});
const technicalIds = ['id', 'organization.uri'];
const rows = computed(() => allRows.value.filter(row => !technicalIds.includes(row.id)));
const technicalRows = computed(() => allRows.value.filter(row => technicalIds.includes(row.id)));
</script>
