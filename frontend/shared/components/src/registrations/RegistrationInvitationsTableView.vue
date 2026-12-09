<template>
    <ModernTableView
        ref="modernTableView"
        :table-object-fetcher="tableObjectFetcher"
        :title="title"
        :column-configuration-id="'registration-invitations'"
        :actions="actions"
        :all-columns="allColumns"
        :default-sort-column="defaultSortColumn"
        :default-sort-direction="defaultSortDirection"
        :estimated-rows="estimatedRows"
        :route
    >
        <p v-if="description" class="style-description-block">
            {{ description }}
        </p>
        <template #empty>
            {{ $t('%1RO') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import { useGlobalEventListener } from '#hooks/useGlobalEventListener.ts';
import ModernTableView from '#tables/ModernTableView.vue';
import { Column } from '#tables/classes/Column.ts';
import { useTableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import type { Group, OrganizationRegistrationPeriod, RegistrationInvitation, StamhoofdFilter } from '@stamhoofd/structures';
import { GroupGenderType, SortItemDirection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, watch } from 'vue';
import { useRegistrationInvitationsObjectFetcher } from '../fetchers/useRegistrationInvitationsObjectFetcher';
import { useRegistrationInvitationActionBuilder } from './classes/RegistrationInvitationActionBuilder';
import { useRegistrationInvitationEventListener } from './classes/useRegistrationInvitationEventListener';

type ObjectType = RegistrationInvitation;

const props = withDefaults(defineProps<{
    /** Without a group, the invitations of every group that match customFilter, without actions. */
    group?: Group | null;
    /** The period the group belongs to. Only needed for membership groups, to resolve their categories. */
    organizationPeriod?: OrganizationRegistrationPeriod | null;
    estimatedRows?: number | null;
    updateTotal?: (total: number | null) => void;
    customFilter?: StamhoofdFilter | null;
    customTitle?: string | null;
    customDescription?: string | null;
}>(), {
    group: null,
    organizationPeriod: null,
    estimatedRows: null,
    updateTotal: undefined,
    customFilter: null,
    customTitle: null,
    customDescription: null,
});

const description = computed(() => {
    if (!props.group) {
        return props.customDescription ?? '';
    }
    let base = $t('%1TI');

    if (hasRestrictions(props.group)) {
        base += ' ' + $t('%1Tw');
    }

    // if group has waiting list
    if (props.group.waitingList !== null) {
        const groupName = props.group.settings.name.toString();
        base += ' ' + $t('%1QG', { group: groupName });
    }

    return base;
});

function hasRestrictions(group: Group) {
    const settings = group.settings;

    if (settings.minAge !== null || settings.maxAge !== null || settings.genderType !== GroupGenderType.Mixed || settings.requireGroupIds.length || settings.preventGroupIds.length || settings.requireDefaultAgeGroupIds.length || settings.requirePlatformMembershipOn || settings.requirePlatformMembershipOnRegistrationDate || settings.requireOrganizationIds.length || settings.requireOrganizationTags.length) {
        return true;
    }

    return false;
}

const getActionBuilder = useRegistrationInvitationActionBuilder();
const actions = props.group ? getActionBuilder({ group: props.group, organizationPeriod: props.organizationPeriod, eventOrigin: 'invitations-table' }).getActions() : [];

const title = props.customTitle ?? $t('%1TY');

useRegistrationInvitationEventListener('updated', async (value) => {
    if (!props.group || value.groupIds.has(props.group.id)) {
        tableObjectFetcher.reset(true, true);
    }
});

useGlobalEventListener('members-deleted', async () => {
    tableObjectFetcher.reset(true, true);
});
useGlobalEventListener('members-added', async () => {
    tableObjectFetcher.reset(true, true);
});
useGlobalEventListener('members-registered', async () => {
    tableObjectFetcher.reset(true, true);
});

function getRequiredFilter(): StamhoofdFilter | null {
    if (!props.group) {
        return props.customFilter;
    }
    return {
        groupId: props.group.id,
    };
}

const objectFetcher = useRegistrationInvitationsObjectFetcher({
    requiredFilter: getRequiredFilter(),
});

const tableObjectFetcher = useTableObjectFetcher<ObjectType>(objectFetcher);

if (props.updateTotal) {
    watch(() => tableObjectFetcher.totalCount, (value) => {
        props.updateTotal?.(value);
    });
}

const allColumns: Column<ObjectType, any>[] = [
    new Column<ObjectType, string>({
        id: 'memberName',
        name: $t('%1Os'),
        getValue: invitation => invitation.member.name,
        minimumWidth: 100,
        recommendedWidth: 200,
        grow: true,
        enabled: true,
        allowSorting: false,
    }),
    new Column<ObjectType, string>({
        id: 'groupName',
        name: $t('Groep'),
        getValue: invitation => invitation.group.name.toString(),
        minimumWidth: 100,
        recommendedWidth: 200,
        allowSorting: false,
        enabled: !props.group,
    }),
    new Column<ObjectType, Date | null>({
        id: 'birthDay',
        name: $t('%17w'),
        getValue: invitation => invitation.member.birthDay,
        format: date => date ? Formatter.dateNumber(date, true) : '',
        minimumWidth: 50,
        recommendedWidth: 170,
        allowSorting: false,
        enabled: false,
    }),
    new Column<ObjectType, Date>({
        id: 'createdAt',
        name: $t('%1QV'),
        getValue: invitation => invitation.createdAt,
        format: (value, width) => {
            if (width < 150) {
                return Formatter.dateNumber(value);
            }
            if (width < 250) {
                return Formatter.date(value, true);
            }

            // show time because enough space in table
            return Formatter.dateTime(value);
        },
        recommendedWidth: 170,
        allowSorting: true,
        grow: true,
        enabled: true,
    }),
];

const defaultSortColumn = allColumns.find(c => c.id === 'createdAt') ?? null;
const defaultSortDirection = defaultSortColumn ? SortItemDirection.DESC : null;

const route = {
    component: async () => (await import('../members/AsyncMemberSegmentedView.vue')).default,
    objectKey: 'registration',
    getProperties: (invitation: RegistrationInvitation) => ({
        memberId: invitation.member.id,
    }),
};
</script>
