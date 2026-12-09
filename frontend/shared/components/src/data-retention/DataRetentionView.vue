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
                <STList v-if="plan" class="illustration-list">
                    <STListItem :selectable="true" data-testid="data-retention-open-plan" @click="openPlan">
                        <template #left>
                            <span class="icon calendar" />
                        </template>
                        <h2 class="style-title-list">
                            {{ $t('Binnenkort gewist') }}
                        </h2>
                        <p class="style-description-small">
                            {{ planSummary }}
                        </p>
                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>
                </STList>

                <hr v-if="plan">
                <h2 v-if="plan">
                    {{ $t('Termijnen') }}
                </h2>

                <STList v-if="settings">
                    <STListItem :selectable="true" data-testid="data-retention-members" @click="openView(() => import('./DataRetentionMembersView.vue'))">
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
                    <STListItem v-if="canSet(DataRetentionKey.Registrations)" :selectable="true" data-testid="data-retention-registrations" @click="openView(() => import('./DataRetentionRegistrationsView.vue'))">
                        <h3 class="style-title-list">
                            {{ $t('Inschrijvingen') }}
                        </h3>
                        <p class="style-description-small">
                            {{ getSummary(DataRetentionKey.Registrations, term => $t('Verwijderen na {term}', { term })) }}
                        </p>
                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>
                    <STListItem v-if="canSet(DataRetentionKey.Orders)" :selectable="true" data-testid="data-retention-orders" @click="openView(() => import('./DataRetentionOrdersView.vue'))">
                        <h3 class="style-title-list">
                            {{ $t('Bestellingen') }}
                        </h3>
                        <p class="style-description-small">
                            {{ getSummary(DataRetentionKey.Orders, term => $t('Anonimiseren na {term}', { term })) }}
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
import { ComponentWithProperties, defineRoutes, NavigationController, useNavigate, usePresent } from '@stamhoofd/browser-navigation';
import type { DataRetentionPlanSummary, DataRetentionSettings } from '@stamhoofd/structures';
import { canSetDataRetentionTerm, DataRetentionKey, formatDataRetentionMonths, getDataRetentionPlanCountName, getDataRetentionTerm, getOwnDataRetentionTerm } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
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
import { loadDataRetentionPlan, loadDataRetentionSettings } from './dataRetentionRequests';
import { useDataRetentionContext, useDataRetentionLevel } from './useDataRetention';

const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();
const present = usePresent();
const level = useDataRetentionLevel();
const retentionContext = useDataRetentionContext();

const title = $t('Bewaartermijnen');
const settings = ref<DataRetentionSettings | null>(null);
const plan = ref<DataRetentionPlanSummary | null>(null);


enum Routes {
    Plan = 'plan',
}

defineRoutes([
    {
        url: Routes.Plan,
        component: async () => (await import('./DataRetentionPlanView.vue')).default,
        paramsToProps: () => ({
            initialPlan: plan.value,
            onUpdated: (updated: DataRetentionPlanSummary) => {
                plan.value = updated;
            },
        }),
    },
]);
const $navigate = useNavigate();

onMounted(async () => {
    try {
        const [loadedSettings, loadedPlan] = await Promise.all([
            loadDataRetentionSettings(context.value, owner),
            // Within a platform, the plan of the platform holds the data of members, and the plan of an organization its orders
            loadDataRetentionPlan(context.value, owner),
        ]);
        settings.value = loadedSettings;
        plan.value = loadedPlan;
    }
    catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
});

const planSummary = computed(() => {
    if (!plan.value) {
        return '';
    }
    const date = Formatter.date(plan.value.executeAt, true);
    const count = plan.value.plannedCount;
    if (!plan.value.recordedAt || count === 0) {
        return $t('Er wordt niets gewist op {date}', { date });
    }
    const rows = plan.value.planned
        .slice(0, 3)
        .map(row => getDataRetentionPlanCountName(row, plan.value!.termNames.get(row.key ?? '') ?? row.key ?? '') + ': ' + Formatter.integer(row.count));
    return $t('Vanaf {date}', { date }) + ' · ' + rows.join(' · ') + (plan.value.planned.length > 3 ? ' · …' : '');
});

async function openPlan() {
    await $navigate(Routes.Plan);
}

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

function canSet(key: string) {
    return canSetDataRetentionTerm(key, level.value, STAMHOOFD.userMode, retentionContext.value);
}

/**
 * The term of the key, and how many keys below it have a shorter term of their own (stored, or by default).
 */
function getSummary(key: string, format: (term: string) => string) {
    if (!settings.value) {
        return '';
    }
    const lookup = settings.value.getLookup();
    const term = formatDataRetentionMonths(getDataRetentionTerm(key, lookup, retentionContext.value));
    const children = new Set([
        ...Object.values(DataRetentionKey) as string[],
        ...[...settings.value.platformTerms, ...settings.value.organizationTerms].map(t => t.key),
    ]);
    const sooner = [...children]
        .filter(child => child.startsWith(key + '.') && canSet(child) && getOwnDataRetentionTerm(child, lookup) !== null)
        .length;
    return format(term) + (sooner ? ' · ' + $t('{count} sneller gewist', { count: sooner }) : '');
}

async function openView(component: Parameters<typeof AsyncComponent>[0]) {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(component, {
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
