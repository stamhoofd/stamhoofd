<template>
    <div class="st-view">
        <STNavigationBar :title="title" />

        <main>
            <h1>{{ title }}</h1>
            <p>
                {{ $t('Kies hoe lang gegevens bewaard blijven. Daarna worden ze automatisch geanonimiseerd of verwijderd.') }}
                <a :href="$domains.getDocs('bewaartermijnen')" class="inline-link" target="_blank" rel="noopener">{{ $t('%19t') }}</a>
            </p>

            <LoadingBoxTransition :error-box="errors.errorBox">
                <STList v-if="settings">
                    <STListItem :selectable="true" data-testid="data-retention-members" @click="openMembers">
                        <h3 class="style-title-list">
                            {{ $t('Leden') }}
                        </h3>
                        <p class="style-description-small">
                            {{ membersSummary }}
                        </p>
                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>
                </STList>
            </LoadingBoxTransition>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import type { DataRetentionSettings } from '@stamhoofd/structures';
import { canSetDataRetentionTerm, DataRetentionKey, formatDataRetentionMonths, getDataRetentionTerm } from '@stamhoofd/structures';
import { computed, onMounted, ref } from 'vue';

import { AsyncComponent } from '#containers/AsyncComponent.ts';
import LoadingBoxTransition from '#containers/LoadingBoxTransition.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useContext } from '#hooks/useContext.ts';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { loadDataRetentionSettings } from './dataRetentionRequests';
import { useDataRetentionContext, useDataRetentionLevel } from './useDataRetention';

const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();
const present = usePresent();
const level = useDataRetentionLevel();
const retentionContext = useDataRetentionContext();

const title = $t('Bewaartermijnen');
const settings = ref<DataRetentionSettings | null>(null);

onMounted(async () => {
    try {
        settings.value = await loadDataRetentionSettings(context.value, owner);
    }
    catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
});

const membersSummary = computed(() => {
    if (!settings.value) {
        return '';
    }
    const lookup = settings.value.getLookup();
    const anonymize = formatDataRetentionMonths(getDataRetentionTerm(DataRetentionKey.Members, lookup, retentionContext.value));

    // Children with an own term are erased sooner
    const own = [...settings.value.platformTerms, ...settings.value.organizationTerms]
        .filter(term => term.months !== null && term.key.startsWith('members.') && canSetDataRetentionTerm(term.key, level.value, STAMHOOFD.userMode, retentionContext.value));
    const sooner = own.length ? ' · ' + $t('{count} sneller gewist', { count: own.length }) : '';

    if (!canSetDataRetentionTerm(DataRetentionKey.Members, level.value, STAMHOOFD.userMode, retentionContext.value)) {
        return $t('Eigen vragenlijsten · de koepel anonimiseert na {term}', { term: anonymize }) + sooner;
    }
    return $t('Anonimiseren na {term}', { term: anonymize }) + sooner;
});

async function openMembers() {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('./DataRetentionMembersView.vue'), {
                    settings: settings.value,
                    onSaved: (updated: DataRetentionSettings) => {
                        settings.value = updated;
                    },
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}
</script>
