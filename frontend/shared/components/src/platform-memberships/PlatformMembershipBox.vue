<template>
    <div class="container">
        <STDefinitionList :aria-label="$t('%YI')">
            <STDefinitionListItem :label="$t('%1PM')" selectable @click="showMember(platformMembership.memberId)">
                <NameWithThumbnail :name="platformMembership.member.name" icon="user" :picture="memberPictures.get(platformMembership.memberId)" />
            </STDefinitionListItem>
            <STDefinitionListItem v-for="row in rows" :key="row.id" :label="row.label" :value="row.value" :placeholder="row.placeholder" :copyable="row.id === 'organization.name'" />
        </STDefinitionList>

        <slot />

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
import { useMemberPictures } from '#members/hooks/useMemberPictures.ts';
import { useShowMember } from '#members/hooks/useShowMember.ts';
import NameWithThumbnail from '#thumbnails/NameWithThumbnail.vue';
import { useGetPlatformMembershipColumns } from './classes/PlatformMembershipColumns';

const props = defineProps<{
    platformMembership: PlatformMembership;
}>();

defineSlots<{
    /** Other sections, above the technical details. */
    default?(): any;
}>();

const columns = useGetPlatformMembershipColumns();
const showMember = useShowMember();
const memberPictures = useMemberPictures(() => [props.platformMembership.memberId]);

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
