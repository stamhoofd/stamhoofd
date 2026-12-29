<template>
    <ModernTableView
        ref="modernTableView"
        :table-object-fetcher="tableObjectFetcher"
        :title="title"
        :column-configuration-id="'registration-invitations'"
        :actions="actions"
        :all-columns="allColumns"
        :list-fields="listFields"
        :list-row="registrationInvitationListRow"
        default-view="columns"
        :default-sort-column="defaultSortColumn"
        :default-sort-direction="defaultSortDirection"
        :estimated-rows="estimatedRows"
        :route
    >
        <p class="style-description-block">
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
import type { Group, OrganizationRegistrationPeriod, PlatformMember, RegistrationInvitation, StamhoofdFilter } from '@stamhoofd/structures';
import { GroupGenderType, SortItemDirection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, watch } from 'vue';
import { useRegistrationInvitationsObjectFetcher } from '../fetchers/useRegistrationInvitationsObjectFetcher';
import { useRegistrationInvitationActionBuilder } from './classes/RegistrationInvitationActionBuilder';
import { useRegistrationInvitationEventListener } from './classes/useRegistrationInvitationEventListener';
import { registrationInvitationListRow } from './registrationInvitationListRow';

type ObjectType = RegistrationInvitation;

const props = withDefaults(defineProps<{
    group: Group;
    /** The period the group belongs to. Only needed for membership groups, to resolve their categories. */
    organizationPeriod?: OrganizationRegistrationPeriod | null;
    estimatedRows?: number | null;
    updateTotal?: (total: number | null) => void;
}>(), {
    organizationPeriod: null,
    estimatedRows: null,
    updateTotal: undefined,
});

const description = computed(() => {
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
const actions = getActionBuilder({ group: props.group, organizationPeriod: props.organizationPeriod, eventOrigin: 'invitations-table' }).getActions();

const title = $t('%1TY');

useRegistrationInvitationEventListener('updated', async (value) => {
    if (value.groupIds.has(props.group.id)) {
        tableObjectFetcher.reloadAfterDelete(value.deleted ?? []);
    }
});

useGlobalEventListener('members-deleted', (deleted: PlatformMember[]) => {
    tableObjectFetcher.reloadAfterDelete(deleted, row => row.member.id);
});
useGlobalEventListener('members-added', async () => {
    tableObjectFetcher.reset(true, true);
});
useGlobalEventListener('members-registered', async () => {
    tableObjectFetcher.reset(true, true);
});

function getRequiredFilter(): StamhoofdFilter | null {
    return {
        groupId: props.group.id,
    };
}

const objectFetcher = useRegistrationInvitationsObjectFetcher({
    requiredFilter: getRequiredFilter(),
});

const tableObjectFetcher = useTableObjectFetcher<ObjectType>(objectFetcher);

if (props.updateTotal) {
    watch(() => tableObjectFetcher.shown.totalCount, (value) => {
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

const listFields = allColumns.filter(column => column.id !== 'memberName');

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
