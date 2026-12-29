<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <SaveView v-if="mandates !== null" class="shade" data-testid="package-payment-step" :title="$t(`%X8`)" :loading="loadingProForma || loading" :disabled="buysCreditsFirst" :action="action" @save="goNext">
            <h1>{{ $t('%X8') }}</h1>

            <STErrorsDefault :error-box="errors.errorBox" />

            <div v-if="canUseCredits" class="container categorized-box">
                <STTitle :level="2">
                    {{ $t('Credits') }}
                </STTitle>
                <STList>
                    <STCheckboxListItem v-model="useCredits" :title="$t('Betalen met credits')" :description="creditsDescription" data-testid="use-credits" />
                </STList>
            </div>

            <div v-if="!payWithCredits && (proFormaData?.payment?.price !== 0 || model.requiresMandate)" class="container categorized-box">
                <h2>
                    {{ $t('%kP') }}
                </h2>
                <p v-if="proFormaData?.payment?.price === 0">
                    {{ $t('%1cG') }}
                </p>

                <STMessageBox v-if="needsMoreCredits" data-testid="needs-more-credits">
                    {{ $t('Je hebt nog {credits} credits. Vanaf {minimum} credits kan je dit pakket activeren zonder betaalmethode te koppelen.', { credits: formatPrice(proFormaData?.creditsBalance ?? 0), minimum: formatPrice(MINIMUM_CREDITS_FOR_PACKAGE) }) }}
                </STMessageBox>

                <template v-if="hasSavedMandates">
                    <STInputBox error-fields="mandateId" :error-box="errors.errorBox" class="max">
                        <STGrid>
                            <PaymentMandateRadioRow v-for="mandate of mandates" :key="mandate.id" v-model="listedMandateId" :mandate="mandate">
                                <p v-if="listedMandateId === mandate.id && !mandate.isDefault && saveMandateAsDefault" class="style-description-small">
                                    <span class="style-tag success"><span class="icon success tiny" /><span>{{ $t('%1UJ') }}</span></span>
                                </p>
                            </PaymentMandateRadioRow>

                            <STGridItem :selectable="true" element-name="label" class="right-stack left-center">
                                <template #left>
                                    <Radio v-model="listedMandateId" name="choose-payment-mandate" :value="null" />
                                </template>

                                <h3 class="style-title-list">
                                    {{ $t('%1TD') }}
                                </h3>
                                <p class="style-description-small">
                                    {{ $t('%1SB') }}
                                </p>

                                <p v-if="model.requiresMandate && listedMandateId === null && saveMandateAsDefault" class="style-description-small">
                                    <span class="style-tag success"><span class="icon success tiny" /><span>{{ $t('%1UJ') }}</span></span>
                                </p>

                                <div v-else-if="!model.requiresMandate && listedMandateId === null" class="option">
                                    <Checkbox v-model="createMandate">
                                        {{ $t('%1T8') }}
                                    </Checkbox>
                                    <Checkbox v-if="createMandate && (!saveMandateAsDefault || mandates.length > 0)" v-model="saveMandateAsDefault">
                                        <h3 class="style-title-list">
                                            {{ $t('%1Tc') }}
                                        </h3>
                                        <p v-if="model.requiresMandate" class="style-description-small">
                                            {{ $t('%1Qc') }}
                                        </p>
                                    </Checkbox>
                                </div>
                            </STGridItem>
                            <RequestProFormaRadioItem v-if="canSelectPurchaseOrder" v-model="purchaseOrderSelected" grid :needs-credits="needsCreditsForPurchaseOrder ? creditsForPackages : null" :loading="startingCreditsPurchase" @buy-credits="buyCreditsFirst" />
                        </STGrid>
                    </STInputBox>
                </template>

                <template v-if="(mandateId === null && model.sellingOrganization.meta.registrationPaymentConfiguration.enableMandates) && !(!model.requiresMandate && mandates.length)">
                    <hr v-if="(mandates.length)">

                    <STInputBox error-fields="createMandate" :error-box="errors.errorBox" class="max" :title="mandates.length && model.sellingOrganization.meta.registrationPaymentConfiguration.enableMandates ? $t('%1QC') : ''">
                        <STList>
                            <STListItem :selectable="!purchaseOrderSelected" :disabled="purchaseOrderSelected" element-name="label" class="right-stack left-center">
                                <template #left>
                                    <Checkbox v-model="createMandate" :disabled="purchaseOrderSelected" />
                                </template>

                                <h3 v-if="model.requiresMandate" class="style-title-list">
                                    {{ $t('%1S1') }}
                                </h3>
                                <h3 v-else>
                                    {{ $t('%1Uy') }}
                                </h3>

                                <p class="style-description-small">
                                    {{ $t('%1Tt') }}
                                </p>
                            </STListItem>
                        </STList>
                    </STInputBox>
                </template>

                <div v-if="listedMandateId === null" class="container">
                    <hr v-if="mandateId === null && model.sellingOrganization.meta.registrationPaymentConfiguration.enableMandates">
                    <STInputBox error-fields="method" :error-box="errors.errorBox" class="max" :title="model.sellingOrganization.meta.registrationPaymentConfiguration.enableMandates && (model.requiresMandate || mandates?.length) ? $t('%M7') : ''">
                        <PaymentSelectionList v-model="listedPaymentMethod" :for-mandate="createMandate || model.requiresMandate" :payment-configuration="paymentConfiguration" :amount="proFormaData?.payment ? remainingPrice : 2_00" :customer="model.checkout.customer" :country="payingOrganization.address.country" :transfer-description="transferDescription">
                            <template v-if="canSelectPurchaseOrder && !hasSavedMandates" #extra>
                                <RequestProFormaRadioItem v-model="purchaseOrderSelected" :needs-credits="needsCreditsForPurchaseOrder ? creditsForPackages : null" :loading="startingCreditsPurchase" @buy-credits="buyCreditsFirst" />
                            </template>
                        </PaymentSelectionList>
                    </STInputBox>
                </div>
            </div>

            <div v-else-if="!payWithCredits" class="container categorized-box">
                <h2>
                    {{ $t('%y2') }}
                </h2>

                <p>{{ $t('%1Z2') }}</p>
            </div>

            <div v-if="model.requiresMandate && model.packages.length" class="container categorized-box">
                <h2>{{ $t('%1Qx') }}</h2>
                <STInputBox class="max">
                    <STList>
                        <STPackageRow v-for="pack of model.packages.filter(p => p.meta.requiresMandate)" :key="pack.id" :pack="pack" />
                    </STList>
                </STInputBox>
                <p class="style-description-small">
                    {{ payWithCredits ? $t('Deze kosten gaan later automatisch van je credits af.') : $t('%1Qw') }}
                </p>
            </div>

            <div v-if="proFormaData?.invoice && (proFormaData.invoice.totalWithVAT !== 0 || proFormaData.invoice.items.find(p => p.unitPrice < 0))" class="container categorized-box">
                <h2>{{ requestsProForma || creditsBreakdown ? $t('Overzicht') : $t('%10c') }}</h2>
                <InvoiceItemsBox :invoice="proFormaData.invoice" />
                <PriceBreakdownBox v-if="creditsBreakdown" :price-breakdown="creditsBreakdown" data-testid="credits-breakdown" />
            </div>

            <div v-else-if="proFormaData?.payment && (proFormaData.payment.price !== 0 || proFormaData.payment.balanceItemPayments.find(p => p.price < 0))" class="container categorized-box">
                <h2>{{ requestsProForma || creditsBreakdown ? $t('Overzicht') : $t('%10c') }}</h2>
                <PaymentItemsBox :payment="proFormaData.payment" />
                <PriceBreakdownBox v-if="creditsBreakdown" :price-breakdown="creditsBreakdown" data-testid="credits-breakdown" />
            </div>
        </SaveView>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { isSimpleError, isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import LoadingViewTransition from '@stamhoofd/components/containers/LoadingViewTransition.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STGrid from '@stamhoofd/components/layout/STGrid.vue';
import STGridItem from '@stamhoofd/components/layout/STGridItem.vue';
import PaymentMandateRadioRow from '@stamhoofd/components/mandates/PaymentMandateRadioRow.vue';
import { useOrganizationPaymentMandates } from '@stamhoofd/components/mandates/useOrganizationPaymentMandates';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import STPackageRow from '@stamhoofd/components/packages/STPackageRow.vue';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import PaymentSelectionList from '@stamhoofd/components/views/PaymentSelectionList.vue';
import type { CheckoutResponse, PriceBreakdown } from '@stamhoofd/structures';
import { OrganizationCheckout, PackagePurchases, PaymentMethod, STPackageType } from '@stamhoofd/structures';
import { CreditPurpose, MINIMUM_CREDITS_FOR_PACKAGE, MINIMUM_CREDITS_PURCHASE } from '@stamhoofd/structures/billing/CreditBalance.js';
import { CreateMandateSettings } from '@stamhoofd/structures/checkout/CreateMandateSettings.js';
import { computed, ref, shallowRef, watch } from 'vue';
import { useActivatePackages } from '../hooks/useActivatePackages';
import type { OrganizationCheckoutViewModel } from '../OrganizationCheckoutViewModel';
import { PayBalanceMode } from '../OrganizationCheckoutViewModel';
import { useStartOrganizationCheckout } from '../useStartOrganizationCheckout';
import { Formatter, sleep } from '@stamhoofd/utility';
import { Request } from '@stamhoofd/common-networking';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import PaymentItemsBox from '@stamhoofd/components/payments/PaymentItemsBox.vue';
import InvoiceItemsBox from '@stamhoofd/components/payments/InvoiceItemsBox.vue';
import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import PriceBreakdownBox from '@stamhoofd/components/views/PriceBreakdownBox.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import RequestProFormaRadioItem from '../../credits/RequestProFormaRadioItem.vue';
import { useCreditsEnabled } from '../../credits/useCreditsEnabled';
import { useProFormaInvoices } from '../../credits/useProFormaInvoices';

const props = defineProps<{
    model: OrganizationCheckoutViewModel;
    saveHandler: (navigate: NavigationActions) => Promise<void>;
}>();

const errors = useErrors();
const payingOrganization = useRequiredOrganization();

const loading = ref(false);
const navigate = useNavigationActions();

const selectedPaymentMethod = computed({
    get: () => props.model.checkout.paymentMethod,
    set: value => props.model.checkout.paymentMethod = value,
});

const { areProFormaInvoicesEnabled, canRequestProFormaInvoice, getPaymentConfiguration } = useCreditsEnabled();
const paymentConfiguration = computed(() => getPaymentConfiguration(props.model.sellingOrganization, props.model.checkout.customer));
const activatePackages = useActivatePackages();
const startOrganizationCheckout = useStartOrganizationCheckout();
const startingCreditsPurchase = ref(false);
const proFormaData = shallowRef<null | CheckoutResponse>(null);
const loadingProForma = ref(false);
const payWithCredits = computed(() => props.model.checkout.paymentMethod === PaymentMethod.Credits);
const useCredits = ref(true);
const totalPrice = computed(() => proFormaData.value?.payment?.price ?? 0);
const canUseCredits = computed(() => !props.model.forceNewMandate
    && !!proFormaData.value
    && proFormaData.value.creditsBalance > 0
    && (canPayAllWithCredits(proFormaData.value) || proFormaData.value.usableCreditsPrice > 0));
const needsMoreCredits = computed(() => props.model.packages.some(p => p.meta.requiresMandate)
    && !!proFormaData.value
    && !proFormaData.value.canPayAllWithCredits
    && totalPrice.value <= MINIMUM_CREDITS_FOR_PACKAGE
    && proFormaData.value.creditsBalance > 0
    && proFormaData.value.creditsBalance < MINIMUM_CREDITS_FOR_PACKAGE);
/** The part that is paid with credits */
const creditsPrice = computed(() => canUseCredits.value && useCredits.value ? (proFormaData.value?.usableCreditsPrice ?? 0) : 0);
const remainingPrice = computed(() => totalPrice.value - creditsPrice.value);
const creditsDescription = computed(() => {
    const balance = proFormaData.value?.creditsBalance ?? 0;
    if (creditsPrice.value === 0) {
        return totalPrice.value === 0
            ? $t('Je hebt {credits} credits. Nu gaat daar nog niets van af.', { credits: Formatter.price(balance) })
            : $t('Je hebt nog {credits} credits.', { credits: Formatter.price(balance) });
    }
    const replacements = {
        used: Formatter.price(creditsPrice.value),
        credits: Formatter.price(balance),
        remaining: Formatter.price(remainingPrice.value),
    };
    if (remainingPrice.value === 0) {
        return $t('Je gebruikt {used} van je {credits} credits. Daarmee is alles betaald.', replacements);
    }
    if (requestsProForma.value) {
        return $t('We gebruiken meteen {used} van je {credits} credits. De resterende {remaining} komt op de pro forma.', replacements);
    }
    return $t('Je gebruikt {used} van je {credits} credits. De resterende {remaining} betaal je hieronder.', replacements);
});
const creditsBreakdown = computed<PriceBreakdown | null>(() => creditsPrice.value === 0
    ? null
    : [
            { name: $t('Betaald met credits'), price: -creditsPrice.value },
            { name: requestsProForma.value ? $t('Op de pro forma') : $t('Nog te betalen'), price: remainingPrice.value },
        ]);
const { createProFormaInvoice } = useProFormaInvoices();
const canRequestProForma = computed(() => canRequestProFormaInvoice(props.model.sellingOrganization, props.model.checkout.customer)
    && props.model.packages.length === 0
    && !props.model.forceNewMandate
    && !payWithCredits.value
    && remainingPrice.value > 0);
/** A purchase order can't pay a package directly, but it can pay the credits for it */
const needsCreditsForPurchaseOrder = computed(() => canRequestProFormaInvoice(props.model.sellingOrganization, props.model.checkout.customer)
    && props.model.packages.length > 0
    && !payWithCredits.value
    && (totalPrice.value > 0 || props.model.requiresMandate));
const canSelectPurchaseOrder = computed(() => canRequestProForma.value || needsCreditsForPurchaseOrder.value);
const isPurchaseOrderSelected = ref(false);
/** An option in the same list as the payment methods, but not a payment method */
const purchaseOrderSelected = computed<boolean, boolean | undefined>({
    get: () => isPurchaseOrderSelected.value && canSelectPurchaseOrder.value,
    set: (value: boolean | undefined) => isPurchaseOrderSelected.value = !!value,
});
const requestsProForma = computed(() => purchaseOrderSelected.value && canRequestProForma.value);
const buysCreditsFirst = computed(() => purchaseOrderSelected.value && needsCreditsForPurchaseOrder.value);
const listedPaymentMethod = computed({
    get: () => purchaseOrderSelected.value ? null : selectedPaymentMethod.value,
    set: (value) => {
        isPurchaseOrderSelected.value = false;
        selectedPaymentMethod.value = value;
    },
});
/** Every transfer that can be invoiced gets a pro forma invoice */
const transferDescription = computed(() => areProFormaInvoicesEnabled(props.model.sellingOrganization) && proFormaData.value?.invoice
    ? $t('Zonder bestelbon. Je krijgt meteen de betaalgegevens en een pro forma factuur. De bevestiging van je betaling kan enkele dagen duren.')
    : null);
const action = computed<ViewAction>(() => requestsProForma.value
    ? { type: 'finish', text: $t('Pro forma aanvragen'), icon: 'success' }
    : proFormaData.value?.payment?.price === 0 || payWithCredits.value
        ? { type: 'finish', text: $t('%X9'), icon: 'success' }
        : { type: 'finish', text: $t('%eX'), icon: 'card' });
const { mandates } = props.model.forceNewMandate || !props.model.sellingOrganization.meta.registrationPaymentConfiguration.enableMandates
    ? { mandates: ref([]) }
    : useOrganizationPaymentMandates({
            sellingOrganizationId: props.model.sellingOrganization.id,
            errors,
        });

watch(mandates, (n, old) => {
    if (old === null && n !== null && n.length) {
        // Select default mandate
        mandateId.value = n.find(m => !m.isBlocked)?.id ?? null;
    }

    if (n && mandateId.value) {
        if (!n.find(pp => pp.id === mandateId.value && !pp.isBlocked)) {
            // Mandate became invalid or blocked: reset
            mandateId.value = n.find(m => !m.isBlocked)?.id ?? null;
        }
    }
});

const mandateId = computed({
    get: () => props.model.checkout.mandate?.id ?? null,
    set: (mandateId: string | null) => {
        if (mandateId === null) {
            props.model.checkout.mandate = null;
            return;
        }
        const found = mandates.value?.find(m => m.id === mandateId);
        if (found) {
            props.model.checkout.mandate = found;

            if (props.model.requiresMandate) {
                // Save as default
                props.model.checkout.createMandate = CreateMandateSettings.create({
                    saveAsDefault: true,
                });
            }
        } else {
            console.error('Mandate not found', mandateId);
        }
    },
});

const hasSavedMandates = computed(() => !!mandates.value?.length && props.model.sellingOrganization.meta.registrationPaymentConfiguration.enableMandates);
/** Undefined when the purchase order is selected instead */
const listedMandateId = computed<string | null | undefined>({
    get: () => hasSavedMandates.value && purchaseOrderSelected.value ? undefined : mandateId.value,
    set: (value) => {
        isPurchaseOrderSelected.value = false;
        mandateId.value = value ?? null;
    },
});

const createMandate = computed({
    get: () => !!props.model.checkout.createMandate,
    set: (createMandate: boolean) => {
        props.model.checkout.createMandate = createMandate
            ? CreateMandateSettings.create({
                    saveAsDefault: props.model.requiresMandate ? true : ((mandates.value?.length ?? 0) === 0),
                })
            : null;
    },
});

const saveMandateAsDefault = computed({
    // If we require a mandate, the choise is to select a new default payment method - so it will always be set as default
    get: () => props.model.checkout.createMandate?.saveAsDefault ?? false,
    set: (saveAsDefault: boolean) => {
        if (props.model.checkout.createMandate) {
            props.model.checkout.createMandate.saveAsDefault = props.model.requiresMandate ? true : saveAsDefault;
        }
    },
});

// Update pro forma
// todo: cancel previous after changes
const realCreateMandate = computed(() => mandates.value === null ? null : ((!!props.model.checkout.createMandate || props.model.requiresMandate) && !props.model.checkout.mandate));
const loadProFormaBag = useRequestOwner();
let lastLoad = 0;
watch(realCreateMandate, (n, old) => {
    if (n === old) {
        return;
    }
    if (n === null) {
        return;
    }

    Request.cancelAll(loadProFormaBag);
    loadProForma().catch(reportCaughtException('browser.dashboard.payment_selection_with_mandates_step_view'));
}, { immediate: true });

function canPayAllWithCredits(response: CheckoutResponse) {
    return response.canPayAllWithCredits;
}

/** Also pays what is already outstanding, because new credits pay that first */
const creditsForPackages = computed(() => {
    const outstanding = [...props.model.checkout.balances.values()].reduce((sum, price) => sum + price, 0);
    const needed = outstanding + Math.max(totalPrice.value - outstanding, MINIMUM_CREDITS_FOR_PACKAGE) - (proFormaData.value?.creditsBalance ?? 0);
    return Math.max(MINIMUM_CREDITS_PURCHASE, Math.ceil(needed / 1_0000) * 1_0000);
});

watch(useCredits, () => {
    if (proFormaData.value && canPayAllWithCredits(proFormaData.value)) {
        Request.cancelAll(loadProFormaBag);
        loadProForma().catch(reportCaughtException('browser.dashboard.payment_selection_with_mandates_step_view'));
    }
});

/** Paying waits until this is done: the credits, the price and the payment method can still change */
async function loadProForma() {
    const load = ++lastLoad;
    loadingProForma.value = true;
    try {
        await updateProForma();
    } finally {
        if (load === lastLoad) {
            loadingProForma.value = false;
        }
    }
}

async function updateProForma() {
    try {
        const response = await activatePackages(
            props.model.checkout.patch({
                proForma: true,
            }), {
                shouldRetry: true,
                owner: loadProFormaBag,
            },
        );
        const old = proFormaData.value;
        proFormaData.value = response;

        const payAllWithCredits = useCredits.value && !props.model.forceNewMandate && canPayAllWithCredits(response);
        if (payAllWithCredits !== payWithCredits.value) {
            // Load again, because no saved payment method is needed when credits pay everything
            props.model.checkout.paymentMethod = payAllWithCredits ? PaymentMethod.Credits : null;
            await updateProForma();
            return;
        }

        if (old) {
            if (old.payment?.price !== undefined && response.payment?.price !== undefined) {
                const from = old.payment.price;
                const to = response.payment.price;

                if (from === 0 && to > from && to < 1_00_00) {
                    Toast.info($t('%1Rx', { price: Formatter.price(to) })).show();
                }
            }
        }
    } catch (e) {
        if (Request.isAbortError(e)) {
            return;
        }
        if (payWithCredits.value && !useCredits.value) {
            props.model.checkout.paymentMethod = null;
        }
        Toast.fromError(e).show();
        errors.errorBox = new ErrorBox(e);
    }
}

async function buyCreditsFirst() {
    if (loading.value || startingCreditsPurchase.value) {
        return;
    }
    startingCreditsPurchase.value = true;
    try {
        const creditPurposes: CreditPurpose[] = [];
        if (props.model.packages.some(p => p.meta.type === STPackageType.Webshops || p.meta.type === STPackageType.SingleWebshop)) {
            creditPurposes.push(CreditPurpose.Webshops);
        }
        if (props.model.packages.some(p => p.meta.type === STPackageType.Members)) {
            creditPurposes.push(CreditPurpose.Members);
        }
        await startOrganizationCheckout({
            payBalanceMode: PayBalanceMode.None,
            sellingOrganization: props.model.sellingOrganization,
            checkout: OrganizationCheckout.create({
                purchases: PackagePurchases.create({ credits: creditsForPackages.value, creditPurposes }),
            }),
            displayOptions: { action: 'show', replace: 100, force: true },
        });
    } finally {
        startingCreditsPurchase.value = false;
    }
}

async function requestProForma() {
    const proForma = await createProFormaInvoice(props.model.sellingOrganization.id, props.model.checkout.patch({ mandate: null, createMandate: null }));
    await navigate.show({
        components: [
            AsyncComponent(() => import('../../credits/ProFormaInvoiceView.vue'), {
                proForma,
                sellingOrganization: props.model.sellingOrganization,
                created: true,
            }),
        ],
        replace: 100, // autocorrects to all
        force: true,
    });
}

async function goNext() {
    if (loading.value || loadingProForma.value || buysCreditsFirst.value) {
        return;
    }
    if (!proFormaData.value) {
        // Loading failed: never pay before the price and the credits are visible
        errors.errorBox = null;
        await loadProForma();
        return;
    }

    loading.value = true;
    errors.errorBox = null;

    try {
        props.model.checkout.creditsPrice = payWithCredits.value ? 0 : creditsPrice.value;
        if (requestsProForma.value) {
            await requestProForma();
            return;
        }

        if (payWithCredits.value) {
            await props.saveHandler(navigate);
            return;
        }

        if (props.model.checkout.mandate) {
            // Not allowed
            props.model.checkout.paymentMethod = PaymentMethod.Unknown;
        }
        if (createMandate.value === false && !props.model.checkout.mandate && props.model.requiresMandate) {
            throw new SimpleError({
                code: 'required_checkbox',
                message: $t('%1SW'),
                field: 'createMandate',
            });
        }
        await props.saveHandler(navigate);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
        if ((isSimpleError(e) || isSimpleErrors(e)) && e.hasCode('insufficient_credits')) {
            // Shows the other payment methods
            await loadProForma();
        }
    } finally {
        loading.value = false;
    }
}
</script>
