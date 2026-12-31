<template>
    <STView :title="$t('Types van activiteiten')">
        <STSecondaryText class="intro" :label="$t('Kies per type wat we al invullen als je een activiteit toevoegt, en welke beheerders ermee kunnen werken.')" />

        <div v-for="group of groups" :key="group.id" class="container" :data-testid="'event-types-' + group.id">
            <template v-if="isPlatform">
                <STSeparator />
                <STTitle :level="2">
                    {{ group.title }}
                </STTitle>
                <STSecondaryText class="intro" :label="group.description" />
            </template>

            <STList>
                <STListItem v-for="type of group.types" :key="type.id" selectable left-align="center" data-testid="event-type-row" @click="edit(type, { isBuiltIn: group.id === 'built-in' })">
                    <template #left>
                        <EventTypeThumbnail :type="type" />
                    </template>
                    <STListItemTitle :title="type.name" />
                    <STSecondaryText :label="getDefaultsText(type.defaults)" />
                    <template #right>
                        <STListItemArrow />
                    </template>
                </STListItem>
            </STList>
        </div>

        <STButton class="add" variant="text" icon="add" data-testid="add-event-type" @click="edit(OrganizationEventType.create({}), { isNew: true })">
            {{ $t('Type toevoegen') }}
        </STButton>
    </STView>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { reportCaughtException } from '#errors/reportCaughtException';
import { useRequiredOrganization } from '#hooks/useOrganization.ts';
import { useFeatureFlag } from '#hooks/useFeatureFlag.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { usePresent } from '@stamhoofd/browser-navigation';
import { getEventTypeDefaults, getEventTypes, OrganizationEventType } from '@stamhoofd/structures';
import type { EventTypeDefaults } from '@stamhoofd/structures/attendance/EventTypeSettings.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed } from 'vue';
import EventTypeThumbnail from './EventTypeThumbnail.vue';

const isPlatform = STAMHOOFD.userMode === 'platform';
const organization = useRequiredOrganization();
const platform = usePlatform();
const present = usePresent();
const hasAttendance = useFeatureFlag()(attendanceFeatureFlag);

const groups = computed(() => {
    const ownTypes = organization.value.meta.eventTypes;
    const builtInTypes = getEventTypes({ platform: platform.value, organization: organization.value })
        .filter(type => !ownTypes.some(t => t.id === type.id))
        .map(({ id, name, description, icon, color }) => OrganizationEventType.create({
            id,
            name,
            description,
            icon,
            color,
            defaults: getEventTypeDefaults(id, organization.value),
        }));

    return [
        ...(builtInTypes.length
            ? [{
                    id: 'built-in',
                    title: $t('Ingebouwde types'),
                    description: $t('Deze types zijn voor alle #groepen hetzelfde. Je kan wel het icoon kiezen, en wat we bij jouw #groep al invullen.'),
                    types: builtInTypes,
                }]
            : []),
        {
            id: 'own',
            title: $t('#Groepseigen types'),
            description: $t('Voeg eigen types toe die enkel van toepassing zijn in je eigen #groep.'),
            types: ownTypes,
        },
    ];
});

function getDefaultsText({ attendanceEnabled, visible, location }: EventTypeDefaults) {
    return [
        hasAttendance && attendanceEnabled ? $t('Aanwezigheden') : '',
        location ? (location.name || location.address?.shortString()) : '',
        visible ? '' : $t('Niet zichtbaar in de kalender'),
    ].filter(text => !!text).join(' · ') || $t('Niets vooraf ingevuld');
}

function edit(type: OrganizationEventType, { isNew = false, isBuiltIn = false }: { isNew?: boolean; isBuiltIn?: boolean }) {
    present({
        components: [
            AsyncComponent(() => import('./EventTypeView.vue'), { type, isNew, isBuiltIn }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}
</script>

<style scoped lang="scss">
.intro {
    margin-bottom: 16px;
}

.add {
    margin-top: 12px;
}
</style>
