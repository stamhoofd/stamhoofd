<template>
    <div class="st-view judicial-records-view">
        <STNavigationBar :title="$t('Uittreksels strafregister')" />

        <main>
            <h1>{{ $t('Uittreksels strafregister') }}</h1>

            <STList>
                <STListItem v-for="destination of destinations" :key="destination.key" :selectable="true" :data-testid="'judicial-records-' + destination.key" @click="open(destination)">
                    <template #left>
                        <span :class="'icon ' + destination.icon" />
                    </template>

                    <h3 class="style-title-list">
                        {{ destination.title }}
                    </h3>
                    <p class="style-description-small">
                        {{ destination.description }}
                    </p>

                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>
        </main>
    </div>
</template>

<script setup lang="ts">
import { useShow } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { JudicialRecordStatus } from '@stamhoofd/structures';
import { computed } from 'vue';
import { AsyncComponent } from '../containers/AsyncComponent';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';

const show = useShow();

/**
 * The queue is a screen of its own; the missing members are the member table with a filter already set, so every
 * action a member table has - mailing the selection, exporting it - works on them without being rebuilt here.
 */
type Destination = {
    key: string;
    icon: string;
    title: string;
    description: string;
    filter?: StamhoofdFilter;
};

const destinations = computed((): Destination[] => [
    {
        key: 'queue',
        icon: 'eye',
        title: $t('Nakijken'),
        description: $t('De uittreksels die een manuele controle nodig hebben.'),
    },
    {
        key: 'missing',
        icon: 'warning',
        title: $t('Ontbrekende leden'),
        description: $t('Leden die een uittreksel moeten aanleveren, of een nieuw.'),
        filter: {
            judicialRecordStatus: {
                $in: [JudicialRecordStatus.Required, JudicialRecordStatus.TemporarilyRejected],
            },
        },
    },
]);

async function open(destination: Destination) {
    if (destination.filter === undefined) {
        await show({ components: [AsyncComponent(() => import('./JudicialRecordQueueView.vue'), {})] });
        return;
    }

    await show({
        components: [
            AsyncComponent(() => import('../members/MembersTableView.vue'), {
                customTitle: destination.title,
                customFilter: destination.filter,
            }),
        ],
    });
}
</script>
