<template>
    <div class="st-view" data-testid="data-retention-plan-view">
        <STNavigationBar :title="title" />

        <main>
            <h1>{{ title }}</h1>

            <LoadingBoxTransition :error-box="errors.errorBox">
                <div v-if="plan" class="container">
                    <template v-if="plan.recordedAt">
                        <p class="style-description-block">
                            {{ $t('Dit plan is vastgelegd op {recordedAt} en wordt uitgevoerd vanaf {executeAt}. Er wordt nooit meer gewist dan wat in dit plan staat.', { recordedAt: Formatter.date(plan.recordedAt, true), executeAt }) }}
                        </p>
                        <p class="style-description">
                            {{ $t('Na het vastleggen kan het zijn dat sommige gegevens toch niet meer gewist worden, bijvoorbeeld door een verlengde termijn of een nieuwe inschrijving. Herbereken het overzicht om te zien wat nu nog gewist wordt. Gegevens die erbij komen, staan ten vroegste in het volgende plan.') }}
                        </p>
                        <STErrorsDefault :error-box="errors.errorBox" />
                        <p class="style-button-bar">
                            <LoadingButton :loading="recalculating || plan.recalculating">
                                <button class="button text" type="button" data-testid="data-retention-recalculate" @click="recalculate">
                                    <span class="icon sync" />
                                    <span>{{ $t('Overzicht herberekenen') }}</span>
                                </button>
                            </LoadingButton>
                        </p>
                        <p v-if="plan.recalculating" class="info-box icon clock">
                            {{ $t('Het overzicht wordt herberekend. Dit kan enkele minuten duren. De aantallen hieronder worden daarna bijgewerkt.') }}
                        </p>
                        <p v-else-if="plan.recalculatedAt" class="style-description-small">
                            {{ $t('Laatst herberekend op {date}.', { date: Formatter.dateTime(plan.recalculatedAt) }) }}
                        </p>
                    </template>
                    <p v-else-if="plan.planning" class="info-box icon clock">
                        {{ $t('Het plan wordt opgesteld. Daarna zie je hier wat gewist wordt vanaf {date}.', { date: executeAt }) }}
                    </p>
                    <p v-else class="info-box">
                        {{ $t('Er staat niets in het plan. Het volgende plan wordt vastgelegd op {date}, minstens een maand voor er iets gewist wordt.', { date: executeAt }) }}
                    </p>

                    <template v-if="plan.recordedAt">
                        <hr>
                        <h2>{{ $t('Wordt gewist vanaf {date}', { date: executeAt }) }}</h2>

                        <p v-if="plan.planned.length === 0" class="info-box">
                            {{ $t('Er wordt niets gewist.') }}
                        </p>
                        <STList v-else>
                            <STListItem v-for="row of plannedRows" :key="row.objectType + row.action + row.key" :selectable="true" :data-testid="'data-retention-plan-row-' + row.action" @click="openPlanned(row, $event)">
                                <h3 class="style-title-list">
                                    {{ getRowName(row) }}
                                </h3>
                                <p v-if="row.action === DataRetentionAction.DeleteUnregistered" class="style-description-small">
                                    {{ $t('Leden zonder inschrijvingen, bijvoorbeeld door een onvoltooide of verwijderde inschrijving. Ze staan daarom niet in je ledenlijst.') }}
                                </p>
                                <p v-else-if="isMemberAnonymize(row) && unregisteredAnonymizeCount > 0" class="style-description-small">
                                    {{ $t('Waarvan {count} leden zonder inschrijvingen, maar waarvoor een document werd aangemaakt. Zij worden 6 maanden nadat ze aangemaakt werden geanonimiseerd. Het document blijft bewaard.', { count: Formatter.integer(unregisteredAnonymizeCount) }) }}
                                </p>
                                <template #right>
                                    <span class="style-description-small">{{ Formatter.integer(row.count) }}</span>
                                    <span class="icon arrow-right-small gray" />
                                </template>
                            </STListItem>
                        </STList>
                    </template>

                    <template v-if="plan.cancelled.length">
                        <hr>
                        <h2>{{ $t('Niet meer gewist') }}</h2>
                        <p class="style-description">
                            {{ $t('Dit stond in het plan, maar wordt niet gewist door een wijziging nadat het plan vastgelegd werd.') }}
                        </p>
                        <STList>
                            <STListItem v-for="row of plan.cancelled" :key="row.objectType + row.reason" :selectable="true" :data-testid="'data-retention-plan-cancelled-' + row.reason" @click="openCancelled(row, $event)">
                                <h3 class="style-title-list">
                                    {{ getDataRetentionCancelReasonName(row.reason, row.objectType) }}
                                </h3>
                                <p v-if="getObjectTypeName(row.objectType)" class="style-description-small">
                                    {{ getObjectTypeName(row.objectType) }}
                                </p>
                                <template #right>
                                    <span class="style-description-small">{{ Formatter.integer(row.count) }}</span>
                                    <span class="icon arrow-right-small gray" />
                                </template>
                            </STListItem>
                        </STList>
                    </template>

                    <template v-if="plan.held.length">
                        <hr>
                        <h2>{{ $t('Blijft voorlopig bewaard') }}</h2>
                        <p class="style-description">
                            {{ $t('De termijn verstrijkt voor de uitvoering, maar er was bij het vastleggen nog een reden om te bewaren. Dit staat niet in het plan.') }}
                        </p>
                        <STList>
                            <STListItem v-for="row of plan.held" :key="row.objectType + row.reason" :selectable="true" :data-testid="'data-retention-plan-held-' + row.reason" @click="openHeld(row, $event)">
                                <h3 class="style-title-list">
                                    {{ getDataRetentionHoldReasonName(row.reason, row.objectType) }}
                                </h3>
                                <template #right>
                                    <span class="style-description-small">{{ Formatter.integer(row.count) }}</span>
                                    <span class="icon arrow-right-small gray" />
                                </template>
                            </STListItem>
                        </STList>
                    </template>
                </div>
            </LoadingBoxTransition>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, useShow } from '@stamhoofd/browser-navigation';
import type { DataRetentionPlanCancelledCount, DataRetentionPlanCount, DataRetentionPlanHeldCount, DataRetentionPlanSummary, StamhoofdFilter } from '@stamhoofd/structures';
import { combineDataRetentionMemberAnonymizeCounts, DataRetentionAction, DataRetentionKey, DataRetentionObjectType, getDataRetentionCancelReasonName, getDataRetentionHoldReasonName, getDataRetentionPlanCountName, parseDataRetentionAuditLogTypeKey } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, onMounted, ref, toRaw } from 'vue';

import LoadingBoxTransition from '#containers/LoadingBoxTransition.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useInterval } from '#hooks/useInterval.ts';
import { useContext } from '#hooks/useContext.ts';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import LoadingButton from '#navigation/LoadingButton.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { loadDataRetentionPlan, loadDataRetentionPlanStatus, recalculateDataRetentionPlan } from './dataRetentionRequests';

const props = withDefaults(defineProps<{
    initialPlan?: DataRetentionPlanSummary | null;
}>(), {
    initialPlan: null,
});

const emit = defineEmits<{
    (e: 'updated', plan: DataRetentionPlanSummary): void;
}>();

const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();
const show = useShow();

const title = $t('Binnenkort gewist');
const plan = ref<DataRetentionPlanSummary | null>(props.initialPlan);
function isMemberAnonymize(row: Pick<DataRetentionPlanCount, 'objectType' | 'action'>) {
    return row.objectType === DataRetentionObjectType.Member && row.action === DataRetentionAction.Anonymize;
}
// Members without registrations, but with a document: in the row of anonymizing members, explained in its description
const unregisteredAnonymizeCount = computed(() => (plan.value?.planned ?? []).filter(row => isMemberAnonymize(row) && row.key === null).reduce((sum, row) => sum + row.count, 0));
const plannedRows = computed(() => combineDataRetentionMemberAnonymizeCounts(plan.value?.planned ?? []));
const recalculating = ref(false);
const executeAt = computed(() => plan.value ? Formatter.date(plan.value.executeAt, true) : '');

onMounted(async () => {
    if (plan.value) {
        return;
    }
    try {
        plan.value = await loadDataRetentionPlan(context.value, owner);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
});

function getRowName(row: DataRetentionPlanCount) {
    return getDataRetentionPlanCountName(row, plan.value?.termNames.get(row.key ?? '') ?? row.key ?? '');
}

async function recalculate() {
    if (recalculating.value || plan.value?.recalculating) {
        return;
    }
    recalculating.value = true;
    errors.errorBox = null;
    try {
        plan.value = await recalculateDataRetentionPlan(context.value, owner);
        emit('updated', plan.value);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
    recalculating.value = false;
}

// The recalculation runs in the background on the server: only load the counts again when it is done.
// An error is shown, and checking goes on: after a short network problem, the counts are still loaded.
let pollingError: ErrorBox | null = null;
useInterval(async () => {
    if (!plan.value?.recalculating) {
        return;
    }
    try {
        const status = await loadDataRetentionPlanStatus(context.value, owner);
        if (pollingError && toRaw(errors.errorBox) === pollingError) {
            errors.errorBox = null;
        }
        pollingError = null;
        if (status.recalculating) {
            return;
        }
        plan.value = await loadDataRetentionPlan(context.value, owner);
        emit('updated', plan.value);
    } catch (e) {
        pollingError = new ErrorBox(e);
        errors.errorBox = pollingError;
    }
}, 5000);

/**
 * The existing tables, filtered on the items of the plan, so searching, filtering, exporting and the usual actions keep working.
 */
async function openTable(objectType: DataRetentionObjectType, name: string, itemFilter: StamhoofdFilter, event: MouseEvent) {
    if (!plan.value?.id) {
        return;
    }
    const customFilter = {
        dataRetentionPlannedItems: {
            $elemMatch: { planId: plan.value.id, ...(itemFilter as object) },
        },
    };
    const customDescription = $t('Gepland vanaf {date}.', { date: executeAt.value });

    if (objectType === DataRetentionObjectType.PaymentGroup) {
        // Both tables load separately: only the one that is chosen
        const openPaymentGroupTable = async (load: () => Promise<{ default: unknown }>) => {
            await show({
                components: [
                    new ComponentWithProperties((await load()).default, {
                        customTitle: name,
                        customDescription,
                        customFilter,
                    }),
                ],
            });
        };
        const menu = new ContextMenu([
            [
                new ContextMenuItem({
                    name: $t('Aanrekeningen'),
                    action: async () => {
                        await openPaymentGroupTable(() => import('./DataRetentionBalanceItemsTableView.vue'));
                    },
                }),
                new ContextMenuItem({
                    name: $t('Betalingen'),
                    action: async () => {
                        await openPaymentGroupTable(() => import('./DataRetentionPaymentsTableView.vue'));
                    },
                }),
            ],
        ]);
        await menu.show({ clickEvent: event });
        return;
    }

    if (objectType === DataRetentionObjectType.Order) {
        await show({
            components: [
                new ComponentWithProperties((await import('./DataRetentionOrdersTableView.vue')).default, {
                    customTitle: name,
                    customDescription,
                    customFilter,
                }),
            ],
        });
        return;
    }

    const tableView = await getTableView(objectType);
    if (tableView) {
        await show({
            components: [
                new ComponentWithProperties(tableView, {
                    customTitle: name,
                    customDescription,
                    customFilter,
                }),
            ],
        });
        return;
    }

    if (objectType === DataRetentionObjectType.RegistrationInvitation) {
        await show({
            components: [
                new ComponentWithProperties((await import('../registrations/RegistrationInvitationsTableView.vue')).default, {
                    customTitle: name,
                    customDescription,
                    customFilter,
                }),
            ],
        });
        return;
    }

    if (objectType === DataRetentionObjectType.Registration) {
        await show({
            components: [
                new ComponentWithProperties((await import('../registrations/RegistrationsTableView.vue')).default, {
                    customTitle: name,
                    customDescription,
                    customFilter,
                }),
            ],
        });
        return;
    }

    await show({
        components: [
            new ComponentWithProperties((await import('../members/MembersTableView.vue')).default, {
                customTitle: name,
                customDescription,
                customFilter,
                hiddenColumnIds: ['age', 'lastRegisteredAt', 'createdAt'],
            }),
        ],
    });
}

async function getTableView(objectType: DataRetentionObjectType) {
    switch (objectType) {
        case DataRetentionObjectType.Document:
            return (await import('./DataRetentionDocumentsTableView.vue')).default;
        case DataRetentionObjectType.Email:
            return (await import('../communication/CommunicationView.vue')).default;
        case DataRetentionObjectType.User:
            return (await import('./DataRetentionAccountsTableView.vue')).default;
        default:
            return null;
    }
}

/**
 * Members need no name: most rows are about members.
 */
function getObjectTypeName(objectType: DataRetentionObjectType): string | null {
    switch (objectType) {
        case DataRetentionObjectType.Member:
            return null;
        case DataRetentionObjectType.Registration:
            return $t('Inschrijvingen');
        case DataRetentionObjectType.RegistrationInvitation:
            return $t('Uitnodigingen');
        case DataRetentionObjectType.Order:
            return $t('Bestellingen');
        case DataRetentionObjectType.Document:
            return $t('Documenten');
        case DataRetentionObjectType.Email:
            return $t('E-mails');
        case DataRetentionObjectType.User:
            return $t('Accounts');
        case DataRetentionObjectType.AuditLog:
            return $t('Logboek');
        case DataRetentionObjectType.PaymentGroup:
            return $t('Betalingen en aanrekeningen');
    }
}

/**
 * Audit logs are planned per type, not per line: the existing audit log, filtered on the type and the date before which the lines are deleted.
 * Without a type or date (e.g. a row of Niet meer gewist), the whole audit log of this level.
 */
async function openAuditLogs(name: string, row: Pick<DataRetentionPlanCount, 'key' | 'before'> | null) {
    const type = row?.key ? parseDataRetentionAuditLogTypeKey(row.key) : null;
    const customFilter = {
        organizationId: context.value.organization?.id ?? null,
        ...(type ? { type } : {}),
        ...(row?.before ? { createdAt: { $lt: row.before } } : {}),
    };
    const component = (await import('../audit-logs/AuditLogsContentView.vue')).default;
    const openLogs = async (objectId: string) => {
        await show({
            components: [
                new ComponentWithProperties(component, {
                    objectIds: [objectId],
                    openLogs,
                }),
            ],
        });
    };
    await show({
        components: [
            new ComponentWithProperties(component, {
                customTitle: name,
                customDescription: $t('Gepland vanaf {date}.', { date: executeAt.value }),
                customFilter,
                openLogs,
            }),
        ],
    });
}

async function openPlanned(row: DataRetentionPlanCount, event: MouseEvent) {
    if (row.objectType === DataRetentionObjectType.AuditLog) {
        await openAuditLogs(getRowName(row), row);
        return;
    }
    await openTable(row.objectType, getRowName(row), {
        action: row.action,
        ...(isMemberAnonymize(row) ? { $or: [{ key: null }, { key: DataRetentionKey.Members }] } : { key: row.key }),
        heldBy: null,
        cancelReason: null,
    }, event);
}

async function openCancelled(row: DataRetentionPlanCancelledCount, event: MouseEvent) {
    if (row.objectType === DataRetentionObjectType.AuditLog) {
        await openAuditLogs(getDataRetentionCancelReasonName(row.reason, row.objectType), null);
        return;
    }
    await openTable(row.objectType, getDataRetentionCancelReasonName(row.reason, row.objectType), {
        cancelReason: row.reason,
    }, event);
}

async function openHeld(row: DataRetentionPlanHeldCount, event: MouseEvent) {
    await openTable(row.objectType, getDataRetentionHoldReasonName(row.reason, row.objectType), {
        heldBy: row.reason,
    }, event);
}
</script>
