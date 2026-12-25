<template>
    <STView :title="title">
        <template v-if="showBackForward" #navigation-right>
            <button type="button" class="button icon navigation arrow-up" :disabled="!hasPrevious" :aria-label="$t('Vorige uitbetaling')" @click="goBack" />
            <button type="button" class="button icon navigation arrow-down" :disabled="!hasNext" :aria-label="$t('Volgende uitbetaling')" @click="goForward" />
        </template>

        <template #title>
            <STTitle>
                {{ title }}
                <template v-if="statusVisual" #suffix>
                    <STTag :label="getSettlementStatusName(settlement.status)" :icon="statusVisual.icon" :variant="statusVisual.variant" />
                </template>
            </STTitle>
        </template>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STColumns>
            <div class="container">
                <STTitle :level="2">
                    {{ $t('Algemeen') }}
                </STTitle>

                <STDefinitionList layout="inline">
                    <STDefinitionListItem :label="settlement.status === SettlementStatus.Paid ? $t('Uitbetaald bedrag') : $t('Bedrag')">
                        <STPrice :label="formatPrice(settlement.amount)" :variant="settlement.amount < 0 ? 'negative' : undefined" />
                    </STDefinitionListItem>
                    <STDefinitionListItem :label="$t('Betaalprovider')">
                        <STThumbnail v-bind="getPaymentProviderVisual(settlement.provider)" size="small" />
                        {{ getPaymentProviderName(settlement.provider) }}
                    </STDefinitionListItem>
                    <STDefinitionListItem :label="$t('Mededeling')" :value="settlement.reference" :placeholder="$t('Geen')" copyable />
                    <STDefinitionListItem :label="$t('Datum')" :value="formatDate(settlement.settledAt, true)" />
                </STDefinitionList>
            </div>

            <div v-if="details ? !missingContents : !errors.errorBox" class="container">
                <STTitle :level="2">
                    {{ $t('Controle') }}
                </STTitle>

                <STDefinitionList v-if="details" layout="inline">
                    <STDefinitionListItem :label="$t('Opbrengsten')" :value="formatPrice(revenueTotal)" />
                    <STDefinitionListItem :label="$t('Ingehouden kosten')" :value="formatPrice(-costsTotal)" />
                    <STDefinitionListItem :label="$t('Totaal')" :value="formatPrice(revenueTotal - costsTotal)" />
                    <STDefinitionListItem :label="$t('Uitbetaald bedrag')" :value="formatPrice(details.amount)">
                        <template v-if="difference === 0" #suffix>
                            <STIcon v-tooltip="$t('De opbrengsten min de kosten komen overeen met het uitbetaalde bedrag.')" name="success" size="small" variant="success" :label="$t('De opbrengsten min de kosten komen overeen met het uitbetaalde bedrag.')" />
                        </template>
                    </STDefinitionListItem>
                </STDefinitionList>
                <STSpinner v-else />
            </div>
        </STColumns>

        <template v-if="missingContents">
            <STSeparator />

            <STMessageBox>
                {{ missingContents }}
            </STMessageBox>
        </template>

        <template v-else-if="details">
            <STSeparator />

            <template v-if="difference !== 0">
                <STMessageBox variant="warning">
                    {{ $t('De opbrengsten min de kosten komen niet overeen met het uitbetaalde bedrag: er is een verschil van {difference}.', { difference: formatPrice(difference) }) }}
                    {{ $t('Mogelijke redenen: het betaalaccount wordt ook gebruikt voor een ander platform, de betaalprovider deed een correctie of hield een reserve in, of nog niet alle transacties zijn opgehaald.') }}
                    {{ $t('Bekijk deze uitbetaling in je account bij {provider} om het verschil te vinden.', { provider: getPaymentProviderName(settlement.provider) }) }}
                </STMessageBox>

                <STSeparator />
            </template>

            <STSegmentedControl v-model="tab" :items="tabs" :labels="[$t('Opbrengsten'), $t('Kosten')]" :counts="tabCounts" />

            <STEmptyState v-if="visibleLines.length === 0" :icon="tab === Tab.Revenue ? 'card' : 'calculator'" :title="tab === Tab.Revenue ? $t('Geen opbrengsten in deze uitbetaling') : $t('Geen kosten ingehouden op deze uitbetaling')" />

            <STList v-else>
                <STListItem v-for="line of visibleLines" :key="line.id" selectable left-align="center" right-layout="stack" data-testid="settlement-line" @click="openLine(line)">
                    <template #left>
                        <STThumbnail v-bind="getSettlementLineThumbnail(line, settlement.provider)" size="large" />
                    </template>

                    <STListItemTitle :title="line.name" />
                    <STSecondaryText v-if="line.description" :label="line.description" />
                    <STSecondaryText v-if="line.invoiceName" :label="$t('Factuur') + ': ' + line.invoiceName" />
                    <STSecondaryText :label="$t('Aantal') + ': ' + formatInteger(line.count)" />

                    <template #right>
                        <STPrice :label="formatPrice(line.price)" :variant="line.price < 0 ? 'negative' : undefined" />
                        <STListItemArrow />
                    </template>
                </STListItem>
            </STList>
        </template>
    </STView>
</template>

<script lang="ts">
enum Tab {
    Revenue = 'Revenue',
    Costs = 'Costs',
}
</script>

<script lang="ts" setup>
import type { Decoder } from '@stamhoofd/common-encoding';
import { useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useBackForward } from '@stamhoofd/components/hooks/useBackForward.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { getPaymentProviderVisual } from '@stamhoofd/components/payments/paymentIcons.ts';
import { getPaymentProviderName } from '@stamhoofd/structures';
import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import { SettlementDetails } from '@stamhoofd/structures/settlements/SettlementDetails.js';
import type { SettlementLine } from '@stamhoofd/structures/settlements/SettlementLine.js';
import { getSettlementLines, hasKnownContents } from '@stamhoofd/structures/settlements/SettlementLine.js';
import { getSettlementStatusName, SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import STEmptyState from '@stamhoofd/ui/feedback/STEmptyState.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STSpinner from '@stamhoofd/ui/feedback/STSpinner.vue';
import STSegmentedControl from '@stamhoofd/ui/inputs/STSegmentedControl.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import STColumns from '@stamhoofd/ui/layout/STColumns.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import type { Ref } from 'vue';
import { getSettlementLineThumbnail } from './getSettlementLineThumbnail';
import { getSettlementTitle } from './getSettlementTitle';

/**
 * One payout of a payment provider: what was paid out, and the revenue and costs that add up to it.
 */
const props = withDefaults(defineProps<{
    settlement: Settlement;
    getNext?: ((settlement: Settlement) => Settlement | null) | null;
    getPrevious?: ((settlement: Settlement) => Settlement | null) | null;

    /** Keeps the tab open when going to the next payout. */
    initialTab?: Tab;
}>(), {
    getNext: null,
    getPrevious: null,
    initialTab: undefined,
});

const context = useContext();
const show = useShow();
const platform = usePlatform();
const owner = useRequestOwner();
const errors = useErrors();

const details = ref(null) as Ref<SettlementDetails | null>;
const tab = ref(props.initialTab ?? Tab.Revenue);
const tabs = [Tab.Revenue, Tab.Costs];
const { hasNext, hasPrevious, goBack, goForward, showBackForward } = useBackForward('settlement', props, computed(() => ({ initialTab: tab.value })));

const title = computed(() => getSettlementTitle(props.settlement));
const statusVisuals: Record<SettlementStatus, { icon: string; variant: IconVariant } | null> = {
    [SettlementStatus.Pending]: { icon: 'clock', variant: 'warning' },
    [SettlementStatus.Failed]: { icon: 'error', variant: 'error' },
    [SettlementStatus.Canceled]: { icon: 'canceled', variant: 'error' },
    [SettlementStatus.Paid]: null,
};
const statusVisual = computed(() => statusVisuals[props.settlement.status]);
const lines = computed(() => details.value ? getSettlementLines(details.value, { platformName: platform.value.config.name }) : { revenue: [], costs: [], revenueTotal: 0, costsTotal: 0 });
const visibleLines = computed(() => tab.value === Tab.Revenue ? lines.value.revenue : lines.value.costs);
const tabCounts = computed(() => [Formatter.integer(lines.value.revenue.length), Formatter.integer(lines.value.costs.length)]);

const revenueTotal = computed(() => lines.value.revenueTotal);
const costsTotal = computed(() => lines.value.costsTotal);
const difference = computed(() => (details.value?.amount ?? 0) - (revenueTotal.value - costsTotal.value));

/**
 * Why there is nothing to check: a provider only reports what is in a payout once it is paid out.
 */
function getMissingContentsReason({ status }: SettlementDetails): string {
    switch (status) {
        case SettlementStatus.Failed:
        case SettlementStatus.Canceled:
            return $t('Deze uitbetaling is niet gelukt. Het geld ging terug naar je saldo bij de betaalprovider, die het later opnieuw uitbetaalt.');
        case SettlementStatus.Pending:
            return $t('Deze uitbetaling is nog in behandeling. De opbrengsten en kosten verschijnen zodra ze is uitbetaald.');
        case SettlementStatus.Paid:
            return $t('De opbrengsten en kosten van deze uitbetaling zijn nog niet opgehaald bij je betaalprovider.');
    }
}

const missingContents = computed(() => {
    if (!details.value || hasKnownContents(details.value, lines.value)) {
        return null;
    }
    return getMissingContentsReason(details.value);
});

async function load() {
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/settlements/' + encodeURIComponent(props.settlement.id) + '/details',
            decoder: SettlementDetails as Decoder<SettlementDetails>,
            owner,
            shouldRetry: true,
        });
        details.value = response.data;
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

function openLine(line: SettlementLine) {
    show({
        components: [
            AsyncComponent(() => import('./SettlementLineView.vue'), {
                settlement: props.settlement,
                line,
            }),
        ],
    }).catch(reportCaughtException('browser.navigation.show'));
}

void load();
</script>
