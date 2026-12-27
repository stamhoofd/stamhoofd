<template>
    <STDefinitionList :aria-label="$t('%YI')">
        <STDefinitionListItem icon="calendar" :label="$t('%ag')" :value="capitalizeFirstLetter(event.dateRange)" />
        <STDefinitionListItem v-if="event.meta.location" icon="location" :label="$t('%aHB')" :value="event.meta.location.name || event.meta.location.address?.toString()" :description="event.meta.location.name ? event.meta.location.address?.toString() : null" :href="googleMapsUrl ?? undefined" arrow="external" />
        <STDefinitionListItem icon="group" :label="$t('%aRp')" :value="ageGroups || ageDescription" :description="ageGroups ? ageDescription : null" />
        <STDefinitionListItem v-if="event.group && !hideGroupStatus" icon="edit" :label="$t('%XE')" :value="registrationDescription" :description="onlyMembersCanRegister ? $t('%5c') : null" :selectable="!differentOrganization && !event.group.closed" @click="openGroup" />
        <slot />
    </STDefinitionList>
</template>

<script setup lang="ts">
import { useAppContext } from '#context/appContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useChooseFamilyMembersForGroup } from '#members/checkout/useCheckoutRegisterItem.ts';
import type { Event, PlatformFamily } from '@stamhoofd/structures';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

const props = withDefaults(
    defineProps<{
        event: Event;
        family?: PlatformFamily | null;
        hideGroupStatus?: boolean;
    }>(),
    {
        family: null,
        hideGroupStatus: false,
    },
);

defineSlots<{
    /** More rows for a specific view. */
    default?(): any;
}>();

const platform = usePlatform();
const app = useAppContext();
const organization = useOrganization();

const googleMapsUrl = computed(() => {
    if (props.event.meta.location?.address) {
        return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(props.event.meta.location.address.toString())}`;
    }
    return null;
});
const differentOrganization = computed(() => props.event.group && (!props.family || (props.family.checkout.cart.isEmpty && props.family.checkout.singleOrganization?.id !== props.event.group.organizationId)));

const ageGroups = computed(() => {
    const prefixes: string[] = [];

    if (props.event.meta.defaultAgeGroupIds !== null) {
        for (const ageGroupId of props.event.meta.defaultAgeGroupIds) {
            const ageGroup = platform.value?.config.defaultAgeGroups.find(g => g.id === ageGroupId);
            if (ageGroup) {
                prefixes.push(ageGroup.name);
            }
        }
    }

    if (props.event.meta.groups !== null) {
        for (const group of props.event.meta.groups) {
            prefixes.push(group.name);
        }
    }

    return Formatter.joinLast(prefixes, ', ', ' ' + $t('%GT') + ' ');
});

const ageDescription = computed(() => {
    const { minAge, maxAge } = props.event.meta;
    if (!props.event.group || (minAge === null && maxAge === null)) {
        return null;
    }

    const year = props.event.startDate.getFullYear();
    if (minAge !== null && maxAge !== null) {
        return minAge === maxAge
            ? $t('%1Fx', { x: minAge, xxxx: year - minAge })
            : $t('%1Fy', { x: minAge, xxxx: year - minAge, y: maxAge, yyyy: year - maxAge });
    }
    return minAge !== null
        ? $t('%1Fz', { x: minAge, xxxx: year - minAge })
        : $t('%1G0', { x: maxAge!, xxxx: year - maxAge! });
});

const registrationDescription = computed(() => {
    const group = props.event.group;
    if (!group) {
        return null;
    }

    const { registrationStartDate, registrationEndDate } = group.settings;
    if (group.notYetOpen) {
        const start = group.activePreRegistrationDate ?? registrationStartDate ?? new Date();
        return registrationEndDate
            ? $t('%1c2', { startDate: Formatter.startDate(start), endDate: Formatter.endDate(registrationEndDate) })
            : $t('%kR', { date: Formatter.startDate(start) });
    }
    if (group.closed) {
        return $t('%1PH');
    }
    return registrationEndDate ? $t('%aQt', { date: Formatter.endDate(registrationEndDate) }) : $t('%28');
});

const onlyMembersCanRegister = computed(() => {
    const group = props.event.group;
    return app !== 'registration' && !!group && !group.closed && !!organization.value && props.event.organizationId !== organization.value.id && !group.settings.allowRegistrationsByOrganization;
});

const chooseFamilyMembersForGroup = useChooseFamilyMembersForGroup();

async function openGroup() {
    if (!props.event.group || !props.family) {
        return;
    }

    await chooseFamilyMembersForGroup({
        group: props.event.group,
        family: props.family,
        displayOptions: {
            action: 'present',
            modalDisplayStyle: 'popup',
        },
    });
}

</script>
