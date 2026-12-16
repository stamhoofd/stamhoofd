<template>
    <div class="st-view">
        <STNavigationBar :title="title" />

        <main>
            <h1>{{ title }}</h1>
            <p>
                {{ $t('Kies hoe lang gegevens bewaard blijven. Wat gewist wordt, kondigen we vooraf aan via e-mail. Een langere termijn geldt meteen, een kortere termijn vanaf het volgende plan.') }}
                <a :href="$domains.getDocs('bewaartermijnen')" class="inline-link" target="_blank" rel="noopener">{{ $t('%19t') }}</a>
            </p>

            <LoadingBoxTransition :error-box="errors.errorBox">
                <div v-if="settings || plan" class="container">
                    <STList v-if="plan" class="illustration-list">
                        <STListItem :selectable="true" data-testid="data-retention-open-plan" @click="openPlan">
                            <template #left>
                                <span class="icon calendar" />
                            </template>
                            <h2 class="style-title-list">
                                {{ $t('Gewist vanaf {date}', { date: Formatter.date(plan.executeAt, true) }) }}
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
                                {{ getSummary(DataRetentionKey.Registrations, term => $t('Anonimiseren na {term}', { term }), count => count === 1 ? $t('1 soort sneller') : $t('{count} soorten sneller', { count })) }}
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
                        <STListItem v-if="canSet(DataRetentionKey.Payments) && !isMembershipOrganization && isPaymentsEnabled" :selectable="true" data-testid="data-retention-payments" @click="openPayments">
                            <h3 class="style-title-list">
                                {{ $t('Betalingen, facturen en aanrekeningen') }}
                            </h3>
                            <p class="style-description-small">
                                {{ getSummary(DataRetentionKey.Payments, term => $t('Verwijderen na {term}', { term })) }}
                            </p>
                            <template #right>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                        <STListItem v-if="canSet(DataRetentionKey.FiscalDocuments)" :selectable="true" data-testid="data-retention-documents" @click="openView(() => import('./DataRetentionDocumentsView.vue'))">
                            <h3 class="style-title-list">
                                {{ $t('Documenten') }}
                            </h3>
                            <p class="style-description-small">
                                {{ documentsSummary }}
                            </p>
                            <template #right>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                        <STListItem v-if="canSet(DataRetentionKey.Emails)" :selectable="true" data-testid="data-retention-emails" @click="openEmails">
                            <h3 class="style-title-list">
                                {{ $t('E-mails') }}
                            </h3>
                            <p class="style-description-small">
                                {{ getSummary(DataRetentionKey.Emails, term => $t('Verwijderen na {term}', { term })) }}
                            </p>
                            <template #right>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                        <STListItem v-if="canSet(DataRetentionKey.Accounts)" :selectable="true" data-testid="data-retention-accounts" @click="openAccounts">
                            <h3 class="style-title-list">
                                {{ $t('Accounts') }}
                            </h3>
                            <p class="style-description-small">
                                {{ getSummary(DataRetentionKey.Accounts, term => $t('Verwijderen na {term}', { term })) }}
                            </p>
                            <template #right>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                        <STListItem v-if="canSet(DataRetentionKey.AuditLogs)" :selectable="true" data-testid="data-retention-audit-logs" @click="openView(() => import('./DataRetentionAuditLogsView.vue'))">
                            <h3 class="style-title-list">
                                {{ $t('Logboek') }}
                            </h3>
                            <p class="style-description-small">
                                {{ auditLogsSummary }}
                            </p>
                            <template #right>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                    </STList>
                </div>
            </LoadingBoxTransition>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, defineRoutes, NavigationController, useNavigate, usePresent } from '@stamhoofd/browser-navigation';
import type { DataRetentionPlanSummary, DataRetentionSettings } from '@stamhoofd/structures';
import { canSetDataRetentionTerm, DATA_RETENTION_ACCOUNT_ACTIVITY_TRACKED_SINCE, DataRetentionKey, formatDataRetentionMonths, getDataRetentionTerm, getOwnDataRetentionTerm, isDataRetentionPaymentsEnabled } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, onMounted, ref } from 'vue';

import { AsyncComponent } from '#containers/AsyncComponent.ts';
import LoadingBoxTransition from '#containers/LoadingBoxTransition.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useContext } from '#hooks/useContext.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { loadDataRetentionPlan, loadDataRetentionSettings } from './dataRetentionRequests';
import { useDataRetentionContext, useDataRetentionLevel } from './useDataRetention';

const context = useContext();
const platform = usePlatform();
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
        present: 'popup',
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
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
});

const planSummary = computed(() => {
    if (!plan.value) {
        return '';
    }
    if (plan.value.planning) {
        return $t('Het plan wordt opgesteld');
    }
    const count = plan.value.plannedCount;
    if (!plan.value.recordedAt || count === 0) {
        return $t('Er wordt niets gewist');
    }
    return count === 1 ? $t('1 gegeven wordt gewist') : $t('{count} gegevens worden gewist', { count: Formatter.integer(count) });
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
    const sooner = own.length ? ' · ' + formatSoonerData(own.length) : '';

    if (!canSetDataRetentionTerm(DataRetentionKey.Members, level.value, STAMHOOFD.userMode, retentionContext.value)) {
        return $t('Eigen vragenlijsten · de koepel anonimiseert na {term}', { term: anonymize }) + sooner;
    }
    return $t('Anonimiseren na {term}', { term: anonymize }) + sooner;
});

function formatSoonerData(count: number) {
    return count === 1 ? $t('1 gegeven sneller') : $t('{count} gegevens sneller', { count });
}

function canSet(key: string) {
    return canSetDataRetentionTerm(key, level.value, STAMHOOFD.userMode, retentionContext.value);
}

/**
 * The term of the key, and how many keys below it have a shorter term of their own (stored, or by default).
 */
function getSummary(key: string, format: (term: string) => string, formatSooner: (count: number) => string = formatSoonerData) {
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
    return format(term) + (sooner ? ' · ' + formatSooner(sooner) : '');
}

const documentsSummary = computed(() => {
    if (!settings.value) {
        return '';
    }
    const lookup = settings.value.getLookup();
    const term = (key: string) => formatDataRetentionMonths(getDataRetentionTerm(key, lookup, retentionContext.value));
    return $t('Fiscale attesten {fiscal} · andere {other}', {
        fiscal: term(DataRetentionKey.FiscalDocuments),
        other: term(DataRetentionKey.OtherDocuments),
    });
});

/**
 * Types of audit logs can also have a longer term, so they are counted as types with an own term.
 */
const auditLogsSummary = computed(() => {
    if (!settings.value) {
        return '';
    }
    const lookup = settings.value.getLookup();
    const term = formatDataRetentionMonths(getDataRetentionTerm(DataRetentionKey.AuditLogs, lookup, retentionContext.value));
    const own = [...settings.value.platformTerms, ...settings.value.organizationTerms]
        .filter(t => t.months !== null && t.key.startsWith(DataRetentionKey.AuditLogs + '.') && canSet(t.key))
        .length;
    return $t('Verwijderen na {term}', { term }) + (own ? ' · ' + (own === 1 ? $t('1 soort met een eigen termijn') : $t('{count} soorten met een eigen termijn', { count: own })) : '');
});

/**
 * Payments of the membership organization follow the terms of the platform (or of Stamhoofd itself, in userMode organization).
 */
/**
 * Until payments are erased, they are only counted for the developers: a term would do nothing.
 */
const isPaymentsEnabled = computed(() => isDataRetentionPaymentsEnabled(platform.value.config.featureFlags));

const isMembershipOrganization = computed(() => !!context.value.organization && context.value.organization.id === platform.value.membershipOrganizationId);

async function openPayments() {
    await openView(() => import('./DataRetentionSingleTermView.vue'), {
        termKey: DataRetentionKey.Payments,
        title: $t('Betalingen, facturen en aanrekeningen'),
        description: $t('Betalingen en aanrekeningen die aan elkaar gekoppeld zijn, worden samen verwijderd, met hun facturen. De termijn start op de laatste datum van dat geheel. Ook onbetaalde bedragen worden verwijderd. Facturen en kosten van Stamhoofd volgen de bewaartermijnen van Stamhoofd en kan je zelf niet instellen.'),
        warning: $t('Je bent zelf verantwoordelijk voor je boekhouding. Bewaar deze gegevens zo lang als de wet vraagt, of exporteer ze eerst.'),
        warningBelowMonths: 10 * 12,
    });
}

async function openEmails() {
    await openView(() => import('./DataRetentionSingleTermView.vue'), {
        termKey: DataRetentionKey.Emails,
        title: $t('E-mails'),
        description: $t('Na de termijn wordt een e-mail verwijderd, met de ontvangers en bijlagen. De termijn start op de dag dat de e-mail verstuurd werd. Uitschrijvingen en bounces blijven bewaard, zodat niemand opnieuw e-mails krijgt na een uitschrijving.'),
    });
}

async function openAccounts() {
    await openView(() => import('./DataRetentionSingleTermView.vue'), {
        termKey: DataRetentionKey.Accounts,
        title: $t('Accounts'),
        description: $t('Na de termijn wordt een account verwijderd. De termijn start op de laatste keer dat iemand zich aanmeldde. Dat houden we bij sinds {date}: wie zich sindsdien niet meer aanmeldde, telt vanaf die datum.', {
            date: Formatter.date(DATA_RETENTION_ACCOUNT_ACTIVITY_TRACKED_SINCE, true),
        }),
        note: $t('Accounts met beheerdersrechten, een openstaand bedrag of een gekoppeld lid worden nooit verwijderd. Een account van een lid wordt pas verwijderd nadat het lid geanonimiseerd of verwijderd werd.'),
    });
}

async function openView(component: Parameters<typeof AsyncComponent>[0], extraProps: Record<string, unknown> = {}) {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(component, {
                    ...extraProps,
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
