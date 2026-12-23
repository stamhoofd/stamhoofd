<template>
    <STListItem :selectable="true">
        <template #left>
            <RegistrationGroupThumbnail :group="group" :badge="badge" />
        </template>

        <h3 class="style-title-list">
            {{ name }}
        </h3>

        <STListItemGrid>
            <STListItemGridRow :value="prices" :label="$t(`%62`)" />
            <STListItemGridRow :value="ageRestriction" :label="$t(`%9S`)" />
            <STListItemGridRow :value="genderRestriction" :label="$t(`%19i`)" />
            <STListItemGridRow v-if="$defaultAgeGroups.length" :value="defaultAgeGroupName" :label="$t(`%1Ny`)" />
            <STListItemGridRow :value="status" :label="$t(`%1A`)" />
        </STListItemGrid>

        <template #right>
            <span class="icon arrow-right-small gray" />
        </template>
    </STListItem>
</template>

<script lang="ts" setup>
import RegistrationGroupThumbnail from '@stamhoofd/components/thumbnails/RegistrationGroupThumbnail.vue';
import STListItemGrid from '@stamhoofd/components/layout/STListItemGrid.vue';
import STListItemGridRow from '@stamhoofd/components/layout/STListItemGridRow.vue';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import type { Group } from '@stamhoofd/structures';
import { GroupGenderType, GroupStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

const props = defineProps<{ group: Group }>();
const platform = usePlatform();

const badge = computed(() => {
    const group = props.group;

    if (group.status !== GroupStatus.Open) {
        return { icon: 'lock' };
    }

    if (group.defaultAgeGroupId === null) {
        return { icon: 'warning' };
    }

    if (group.settings.prices.length === 1 && group.settings.prices[0].price.price === 0) {
        return { icon: 'gift' };
    }

    return undefined;
});

const name = computed(() => props.group.settings.name);

const prices = computed(() => {
    return props.group.settings.pricesTextList;
});

const ageRestriction = computed(() => {
    const group = props.group;

    const max = group.settings.maxAge;
    const min = group.settings.minAge;

    if (max !== null && min !== null) {
        return `${min} - ${max}`;
    }

    if (max !== null) {
        return `tot ${max}`;
    }

    if (min !== null) {
        return `${min}+`;
    }

    return 'Geen restrictie';
});

const genderRestriction = computed(() => {
    const group = props.group;

    switch (group.settings.genderType) {
        case GroupGenderType.OnlyMale: return 'Enkel jongens';
        case GroupGenderType.OnlyFemale: return 'Enkel meisjes';
        case GroupGenderType.Mixed: return 'Gemengd';
        default: return '';
    }
});

const status = computed(() => {
    const group = props.group;

    switch (group.status) {
        case GroupStatus.Open: return 'Open';
        case GroupStatus.Closed: return 'Gesloten';
        default: return 'Onbekend';
    }
});

const $defaultAgeGroups = computed(() => platform.value.config.defaultAgeGroups);

const defaultAgeGroupName = computed(() => {
    const group = props.group;

    const defaultAgeGroups = $defaultAgeGroups.value;
    const defaultAgeGroupId = group.defaultAgeGroupId;
    if (!defaultAgeGroupId) {
        return 'Niet verzekerd!';
    }

    const defaultAgeGroup = defaultAgeGroups.find(g => g.id === defaultAgeGroupId);

    if (!defaultAgeGroup) {
        return 'Onbekend';
    }

    return defaultAgeGroup.name;
});
</script>
