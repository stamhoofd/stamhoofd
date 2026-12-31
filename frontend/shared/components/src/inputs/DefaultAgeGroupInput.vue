<template>
    <STDropdown v-model="model" width="full" :label="$t('Aansluiting/verzekering #koepel')" :options="options" description-in-details data-testid="default-age-group" />
</template>

<script lang="ts" setup>
import type { DefaultAgeGroup, PlatformMembershipType } from '@stamhoofd/structures';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import { Sorter } from '@stamhoofd/utility';
import { computed } from 'vue';

const model = defineModel<string | null>({ required: true });

const props = defineProps<{
    ageGroups: DefaultAgeGroup[];
    /** To name the automatic membership of the age groups, when they don't all have the same one. */
    membershipTypes: PlatformMembershipType[];
}>();

const hasSeveralMembershipTypes = computed(() => new Set(props.ageGroups.map(ageGroup => ageGroup.defaultMembershipTypeId).filter(id => id !== null)).size > 1);

const options = computed<DropdownOption<string | null>[]>(() => [
    // The sections have the order of their first option
    ...[...props.ageGroups].sort((a, b) => Sorter.byBooleanValue(a.defaultMembershipTypeId !== null, b.defaultMembershipTypeId !== null)).map(ageGroup => ({
        value: ageGroup.id,
        label: ageGroup.name,
        detail: getAgeRange(ageGroup),
        description: ageGroup.description || undefined,
        section: getSection(ageGroup),
        image: ageGroup.squarePhoto?.getPathForSize(36, 36),
    })),
    {
        value: null,
        label: $t('Geen aansluiting of verzekering'),
        description: $t('Deze groep wordt niet aangesloten bij #koepel'),
        section: $t('%9R'),
    },
]);

function getSection({ defaultMembershipTypeId }: DefaultAgeGroup) {
    if (defaultMembershipTypeId === null) {
        return $t('%9R');
    }
    const name = hasSeveralMembershipTypes.value ? props.membershipTypes.find(type => type.id === defaultMembershipTypeId)?.name : undefined;
    return name ? $t('Automatische aansluiting: {name}', { name }) : $t('%9P');
}

function getAgeRange({ minAge, maxAge }: DefaultAgeGroup) {
    if (minAge !== null && maxAge !== null) {
        return minAge === maxAge
            ? $t('%1Wl', { x: minAge.toString() })
            : $t('{min}-{max} jaar', { min: minAge.toString(), max: maxAge.toString() });
    }
    if (minAge !== null) {
        return $t('%1Ue', { x: minAge.toString() });
    }
    if (maxAge !== null) {
        return $t('%1c6', { x: maxAge.toString() });
    }
    return undefined;
}
</script>
