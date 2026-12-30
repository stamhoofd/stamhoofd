<template>
    <LoadingBoxTransition :loading="loadingStripeAccounts">
        <div class="container">
            <STErrorsDefault :error-box="errors.errorBox" />
            <STInputBox v-if="(stripeAccountObject === null && stripeAccounts.length > 0) || stripeAccounts.length > 1 || (stripeAccounts.length > 0 && hasMollieOrBuckaroo)" error-fields="stripeAccountId" :title="$t(`%JM`)">
                <STDropdown v-model="stripeAccountId" width="full" :label="$t('%JM')" :placeholder="$t('%aLm')" :options="accountOptions" />
            </STInputBox>
            <p v-if="stripeAccountObject && stripeAccountObject.warning" class="with-button" :class="[stripeAccountObject.warning.type + '-box', { selectable: canManagePaymentAccounts }]" @click="canManagePaymentAccounts && navigate(Routes.Settings)">
                {{ stripeAccountObject.warning.summary }}

                <STButton v-if="canManagePaymentAccounts" variant="text">
                    {{ stripeAccountObject.warning.type === 'info' ? $t('%1EY') : $t('%1V8') }}
                </STButton>
            </p>
            <MollieWarningBox v-if="stripeAccountObject === null && canManagePaymentAccounts" @reconnect="navigate(Routes.Settings)" />

            <STList>
                <STListItem v-for="method in sortedPaymentMethods" :key="method" :selectable="true" element-name="label" :class="{'left-center': !(getPaymentMethod(method) && (getDescription(method) || getSettingsDescription(method)))}" @click="canEnablePaymentMethod(method) ? undefined : setPaymentMethod(method, true)">
                    <template #left>
                        <Checkbox :model-value="getPaymentMethod(method)" :disabled="!canEnablePaymentMethod(method)" @update:model-value="setPaymentMethod(method, $event)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ getName(method) }}
                    </h3>
                    <p v-if="getPaymentMethod(method) && getDescription(method)" class="style-description-small pre-wrap" v-text="getDescription(method)" />
                    <p v-if="getPaymentMethod(method) && getSettingsDescription(method)" class="style-description-small pre-wrap" v-text="getSettingsDescription(method)" />

                    <template v-if="!canEnablePaymentMethod(method)" #right>
                        <button v-if="canManagePaymentAccounts" class="button text selected" type="button" @click.stop="navigate(Routes.Settings)">
                            <span>{{ $t('%1Lx') }}</span>
                            <span class="icon arrow-right-small" />
                        </button>
                    </template>
                    <template v-else #right>
                        <button v-if="getPaymentMethod(method)" class="icon button settings" type="button" @click="editPaymentMethodSettings(method)" />
                    </template>
                </STListItem>
            </STList>

            <template v-if="showAdministrationFee">
                <hr>
                <h2>{{ $t('%xK') }}</h2>
                <p>{{ $t('%1') }}</p>

                <div class="split-inputs">
                    <PriceInputBox v-model="fixed" error-fields="administrationFee.fixed" :error-box="errors.errorBox" :title="$t(`%JN`)" :min="0" :required="true" :placeholder="$t(`%JN`)" :validator="errors.validator" />

                    <PermyriadInputBox v-model="percentage" error-fields="administrationFee.percentage" :error-box="errors.errorBox" :title="$t(`%2I`)" :required="true" :placeholder="$t(`%2I`)" :validator="errors.validator" />
                </div>

                <Checkbox v-if="fixed > 0" v-model="zeroIfZero">
                    {{ $t('%JL') }}
                </Checkbox>

                <p v-if="percentage && exampleAdministrationFee1" class="style-description-small">
                    {{ $t('%14F', {
                        exampleAdministrationFee1: formatPrice(exampleAdministrationFee1),
                        exampleAdministrationFeeValue1: formatPrice(exampleAdministrationFeeValue1),
                        exampleAdministrationFee2: formatPrice(exampleAdministrationFee2),
                        exampleAdministrationFeeValue2: formatPrice(exampleAdministrationFeeValue2)
                    }) }}
                </p>
            </template>

            <template v-if="$isStamhoofd && organization.id === platform.membershipOrganizationId && (enableMandates || sortedPaymentMethods.find(p => PaymentMethodHelper.canCreateMandate(p))) && type === 'registration'">
                <hr>
                <h2>{{ $t('%1SI') }}</h2>
                <p>{{ $t('%1Ry') }}</p>

                <STList>
                    <CheckboxListItem v-model="enableMandates" :label="$t('%1S0')" :description="$t('%1RD')" />
                </STList>
            </template>

            <template v-if="type === 'registration' && isStamhoofd(organization)">
                <STSeparator />
                <STTitle :level="2">
                    {{ $t('%ahc') }}
                </STTitle>
                <p>{{ $t('Voorlopig enkel voor klanten die dit ook in hun eigen Experimenten hebben aanstaan. Zet je het uit, dan blijven de credits en openstaande pro forma’s van klanten bruikbaar.') }}</p>

                <STList>
                    <STCheckboxListItem v-model="enableCredits" data-testid="enable-credits" :title="$t('Credits en bestelbonnen aanvaarden')" :description="$t('Klanten kunnen credits aankopen, en betalen met een pro forma factuur en bestelbon. Voor bestelbonnen moet overschrijving ook aanstaan.')" />
                </STList>
            </template>
        </div>
    </LoadingBoxTransition>
</template>

<script lang="ts" setup>
import mollieLogo from '@stamhoofd/assets/images/partners/icons/mollie-square.png';
import stripeLogo from '@stamhoofd/assets/images/partners/icons/stripe-square.svg';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { defineRoute, useNavigate, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform';
import LoadingBoxTransition from '@stamhoofd/components/containers/LoadingBoxTransition.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useValidation } from '@stamhoofd/components/errors/useValidation.ts';
import type { Validator } from '@stamhoofd/components/errors/Validator.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useVisibilityChange } from '@stamhoofd/components/hooks/useVisibilityChange.ts';
import { useCountry } from '@stamhoofd/components/hooks/useCountry.ts';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import CheckboxListItem from '@stamhoofd/components/inputs/CheckboxListItem.vue';
import PermyriadInputBox from '@stamhoofd/components/inputs/PermyriadInputBox.vue';
import PriceInputBox from '@stamhoofd/components/inputs/PriceInputBox.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage';
import { Toast, ToastButton } from '@stamhoofd/frontend-notifications/Toast';
import MollieWarningBox from '@stamhoofd/components/mollie/MollieWarningBox.vue';
import { getStripeAccountLabel } from '@stamhoofd/components/stripe/isOwnStripeAccount.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { AdministrationFeeSettings, PaymentConfiguration, PaymentMethod, PaymentMethodHelper, PaymentProvider, PrivatePaymentConfiguration, StripeAccount, TransferDescriptionType } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter, Sorter } from '@stamhoofd/utility';
import { computed, nextTick, ref } from 'vue';
import { useCreditsEnabled } from '../views/dashboard/settings/credits/useCreditsEnabled';

const props = withDefaults(defineProps<{
    type: 'registration' | 'webshop';
    showAdministrationFee?: boolean;
    validator?: Validator | null;
    privateConfig: PrivatePaymentConfiguration;
    config: PaymentConfiguration;
    choices?: PaymentMethod[] | null;
}>(), {
    showAdministrationFee: true,
    validator: null,
    choices: null,
});

const loadingStripeAccounts = ref(false);
const stripeAccounts = ref<StripeAccount[]>([]);
let lastLoad = 0;
let stripeAccountsLoaded = false;

const context = useContext();
const auth = useAuth();
// This box is also shown to administrators of a single webshop
const canManagePaymentAccounts = computed(() => auth.hasFullAccess());
const owner = useRequestOwner();
const platform = usePlatform();
const organization = useRequiredOrganization();
const emit = defineEmits<{
    'patch:privateConfig': [value: AutoEncoderPatchType<PrivatePaymentConfiguration>];
    'patch:config': [value: AutoEncoderPatchType<PaymentConfiguration>];
}>();

const { isStamhoofd } = useCreditsEnabled();
const country = useCountry();
const errors = useErrors({ validator: props.validator });
const present = usePresent();
const navigate = useNavigate();

loadStripeAccounts().catch(reportCaughtException('browser.dashboard.edit_payment_methods_box'));

// An account can be added or fixed in the payment accounts that open on top of this view, or in another tab
useVisibilityChange(() => loadStripeAccounts(true), undefined, false, { onFocusChange: true });

if (props.validator) {
    useValidation(props.validator, async () => {
        clean();
        await nextTick();

        if (loadingStripeAccounts.value) {
            errors.errorBox = new ErrorBox(new SimpleError({
                code: 'loading',
                message: $t('%JO'),
            }));
            return false;
        }

        if (props.config.paymentMethods.length === 0) {
            errors.errorBox = new ErrorBox(new SimpleError({
                code: 'no_payment_methods',
                message: $t('%JP'),
            }));
            return false;
        }

        errors.errorBox = null;

        return true;
    });
}

function patchPrivateConfig(patch: AutoEncoderPatchType<PrivatePaymentConfiguration>) {
    emit('patch:privateConfig', patch);
}
function patchConfig(patch: AutoEncoderPatchType<PaymentConfiguration>) {
    emit('patch:config', patch);
}

enum Routes {
    Settings = 'instellingen',
}

defineRoute({
    url: 'instellingen',
    name: Routes.Settings,
    component: async () => (await import('../views/dashboard/settings/PaymentSettingsView.vue')).default,
    present: 'popup',
});

async function editPaymentMethodSettings(paymentMethod: PaymentMethod) {
    await present({
        components: [
            AsyncComponent(() => import('./EditPaymentMethodSettingsView.vue'), {
                type: props.type,
                paymentMethod,
                configuration: props.config,
                saveHandler: async (configuration: AutoEncoderPatchType<PaymentConfiguration>) => {
                    patchConfig(configuration);
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

/**
 * @param isRefresh Only update the accounts, without changing the selected payment methods
 */
async function loadStripeAccounts(isRefresh = false) {
    if (isRefresh && loadingStripeAccounts.value) {
        return;
    }
    // Refreshes can overlap: only the answer to the last one counts
    const id = ++lastLoad;
    try {
        if (!isRefresh) {
            loadingStripeAccounts.value = true;
        }
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/stripe/accounts',
            decoder: new ArrayDecoder(StripeAccount as Decoder<StripeAccount>),
            shouldRetry: true,
            owner,
        });
        if (id !== lastLoad) {
            return;
        }
        // Someone who could already choose an account and has none selected doesn't want one
        const hasChosenNone = isRefresh && stripeAccounts.value.length > 0 && !stripeAccountId.value;
        stripeAccounts.value = response.data;
        stripeAccountsLoaded = true;
        if (!stripeAccountObject.value) {
            const newId = hasMollieOrBuckaroo.value || hasChosenNone ? null : (stripeAccounts.value[0]?.id ?? null);
            if (newId !== stripeAccountId.value) {
                stripeAccountId.value = newId;
            }
        }

        if (isRefresh) {
            return;
        }
        nextTick().finally(() => {
            setDefaultSelection();
        }).catch(reportCaughtException('browser.dashboard.edit_payment_methods_box'));
    } catch (e) {
        reportBrowserException('browser.dashboard.edit_payment_methods_box', e);
        console.error(e);
        if (!isRefresh) {
            new Toast($t('%JQ'), 'error red').show();
        }
    }
    if (!isRefresh) {
        loadingStripeAccounts.value = false;
    }
}

function setDefaultSelection() {
    if (props.config.paymentMethods.length === 0) {
        const ignore = [
            PaymentMethod.Unknown,
            PaymentMethod.Transfer,
            PaymentMethod.PointOfSale,
        ];

        let found = false;

        // Check if online payments are enabled
        for (const p of sortedPaymentMethods.value) {
            if (!ignore.includes(p) && canEnablePaymentMethod(p)) {
                setPaymentMethod(p, true);
                found = true;
            }
        }

        if (!found) {
            // Enable point of sale
            setPaymentMethod(PaymentMethod.PointOfSale, true);
        }
    } else {
        clean();
    }
}

const stripeAccountId = computed({
    get: () => {
        return props.privateConfig.stripeAccountId;
    },
    set: (value: string | null) => {
        patchPrivateConfig(PrivatePaymentConfiguration.patch({
            stripeAccountId: value,
        }));

        // Clear all unsupported payment methods
        nextTick().finally(() => {
            clean();
        }).catch(reportCaughtException('browser.dashboard.edit_payment_methods_box'));
    },
});

function clean() {
    if (!stripeAccountsLoaded) {
        // We don't know which payment methods can't be used
        return;
    }
    for (const method of props.config.paymentMethods) {
        if (!canEnablePaymentMethod(method)) {
            setPaymentMethod(method, false, true);
        }
    }
}

const stripeAccountObject = computed(() => {
    return stripeAccounts.value.find(a => a.id === stripeAccountId.value) ?? null;
});

const sortedPaymentMethods = computed(() => {
    if (props.choices !== null) {
        return props.choices;
    }

    const r: PaymentMethod[] = [];

    // Force a given ordering
    if (country.value === Country.Netherlands) {
        r.push(PaymentMethod.iDEAL);
    }

    // Force a given ordering
    r.push(PaymentMethod.Bancontact);

    // Force a given ordering
    if (canEnablePaymentMethod(PaymentMethod.Payconiq)) {
        r.push(PaymentMethod.Payconiq);
    }

    r.push(PaymentMethod.CreditCard);

    // Force a given ordering
    if (country.value != Country.Netherlands) {
        r.push(PaymentMethod.iDEAL);
    }

    r.push(PaymentMethod.Transfer);
    r.push(PaymentMethod.PointOfSale);

    // Sort so all disabled are at the end:
    r.sort((a, b) => Sorter.byBooleanValue(canEnablePaymentMethod(a), canEnablePaymentMethod(b)));
    return r;
});

function getName(paymentMethod: PaymentMethod): string {
    return PaymentMethodHelper.getPluralNameCapitalized(paymentMethod);
}

function providerText(provider: PaymentProvider | null, map: { [key: string]: string }): string {
    if (provider === null) {
        return '';
    } else {
        return map[provider];
    }
}

function getDescription(paymentMethod: PaymentMethod): string {
    const provider = organization.value.privateMeta?.getPaymentProviderFor(paymentMethod, stripeAccountObject.value?.meta) ?? PaymentProvider.Stripe;

    switch (paymentMethod) {
        case PaymentMethod.Transfer: return $t('%5O');
        case PaymentMethod.Payconiq:
            return providerText(provider, {
                [PaymentProvider.Payconiq]: $t('%1ce'),
                [PaymentProvider.Buckaroo]: $t('%1F'),
            });
        case PaymentMethod.Bancontact:
            return providerText(provider, {
                [PaymentProvider.Buckaroo]: $t('%1F'),
                [PaymentProvider.Mollie]: $t('%w'),
                [PaymentProvider.Stripe]: '',
            });

        case PaymentMethod.iDEAL:
            return providerText(provider, {
                [PaymentProvider.Buckaroo]: $t('%1F'),
                [PaymentProvider.Mollie]: $t('%w'),
                [PaymentProvider.Stripe]: '',
            });
        case PaymentMethod.CreditCard:
            return providerText(provider, {
                [PaymentProvider.Buckaroo]: $t('%1F'),
                [PaymentProvider.Mollie]: $t('%w'),
                [PaymentProvider.Stripe]: '',
            });
        case PaymentMethod.Unknown: return '';
        case PaymentMethod.AccountDeductions: return '';
        case PaymentMethod.Credits: return '';
        case PaymentMethod.DirectDebit: return $t('%74');
        case PaymentMethod.PointOfSale: return $t('%5Z');
    }
}

function getSettingsDescription(paymentMethod: PaymentMethod): string {
    const texts: string[] = [];
    const settings = props.config.paymentMethodSettings.get(paymentMethod);

    if (settings) {
        if (settings.minimumAmount !== 0) {
            texts.push($t('%JR') + ' ' + Formatter.price(settings.minimumAmount));
        }

        if (settings.warningText) {
            if (settings.warningAmount !== null) {
                texts.push($t('%JS') + ' ' + Formatter.price(settings.warningAmount));
            } else {
                texts.push($t('%JT'));
            }
        }

        if (settings.companiesOnly) {
            texts.push($t('%JU'));
        }
    }

    if (paymentMethod === PaymentMethod.Transfer) {
        if (!props.config.transferSettings.iban) {
            texts.push($t('%JV'));
        } else {
            texts.push($t('%JW') + ' ' + props.config.transferSettings.iban);
        }

        if (props.config.transferSettings.creditor) {
            texts.push($t('%JX') + ' ' + props.config.transferSettings.creditor);
        }

        texts.push($t('%JY') + ' ' + transferTypes.value.find(t => t.value === props.config.transferSettings.type)?.name + (prefix.value && props.config.transferSettings.type !== TransferDescriptionType.Structured ? ' (' + prefix.value + ')' : ''));
    }

    return texts.join('\n');
}

function getPaymentMethod(method: PaymentMethod) {
    return props.config.paymentMethods.includes(method);
}

function setPaymentMethod(method: PaymentMethod, enabled: boolean, force = false) {
    if (enabled === getPaymentMethod(method)) {
        return;
    }

    const arr = new PatchableArray<PaymentMethod, PaymentMethod, PaymentMethod>();
    if (enabled) {
        const error = getEnableError(method);
        if (!force && props.choices === null && error) {
            const toast = new Toast(error.text, error.type === 'info' ? 'info' : 'error red');

            if (canManagePaymentAccounts.value) {
                toast.setButton(new ToastButton($t('%aSJ'), () => {
                    navigate(Routes.Settings).catch(reportCaughtException('browser.dashboard.edit_payment_methods_box'));
                }, 'settings'));
            }

            toast.setHide(15 * 1000).show();
            return;
        }
        arr.addPut(method);
    } else {
        if (!force && props.choices === null && props.config.paymentMethods.length === 1) {
            new Toast($t('%JZ'), 'error red').show();
            return;
        }

        arr.addDelete(method);
    }

    patchConfig(PaymentConfiguration.patch({
        paymentMethods: arr,
    }));

    if (enabled && method === PaymentMethod.Transfer) {
        // Open dialog
        editPaymentMethodSettings(method).catch(reportCaughtException('browser.dashboard.edit_payment_methods_box'));
    }
}

function canEnablePaymentMethod(method: PaymentMethod) {
    return props.choices !== null || !getEnableError(method);
}

const hasMollieOrBuckaroo = computed(() => {
    return organization.value.privateMeta?.buckarooSettings !== null || !!organization.value.privateMeta?.mollieOnboarding?.canReceivePayments;
});

const accountOptions = computed(() => {
    const options: DropdownOption<string | null>[] = [];
    if (organization.value.privateMeta?.buckarooSettings !== null) {
        options.push({ value: null, label: $t('%2Q'), icon: 'card' });
    } else if (hasMollieOrBuckaroo.value) {
        options.push({ value: null, label: $t('%1x'), image: mollieLogo, icon: 'card' });
    } else {
        options.push({ value: null, label: $t('%1FW'), icon: 'card-off' });
    }

    for (const account of stripeAccounts.value) {
        const { bank_account_last4: last4, business_profile: profile } = account.meta;
        options.push({
            value: account.id,
            label: getStripeAccountLabel(account),
            description: [
                profile.name !== account.name ? profile.name : null,
                last4 ? `•••• ${last4}` : null,
                account.accountId,
            ].filter(Boolean).join(' · '),
            image: stripeLogo,
            icon: 'card',
        });
    }
    return options;
});

function getEnableError(paymentMethod: PaymentMethod): { text: string; type: 'info' | 'error' } | undefined {
    if (paymentMethod === PaymentMethod.Unknown || paymentMethod === PaymentMethod.Transfer || paymentMethod === PaymentMethod.PointOfSale) {
        return;
    }

    if (organization.value.privateMeta?.getPaymentProviderFor(paymentMethod, stripeAccountObject.value?.meta)) {
        return;
    }

    if (organization.value.privateMeta?.buckarooSettings?.paymentMethods.includes(paymentMethod)) {
        return;
    }

    switch (paymentMethod) {
        case PaymentMethod.Payconiq: {
            if ((organization.value.privateMeta?.payconiqApiKey ?? '').length === 0) {
                return { text: $t('%Ja'), type: 'error' };
            }
            break;
        }

        case PaymentMethod.iDEAL:
        case PaymentMethod.CreditCard:
        case PaymentMethod.DirectDebit:
        case PaymentMethod.Bancontact: {
            if (stripeAccountObject.value) {
                return stripeAccountObject.value.getUnavailableMessage(paymentMethod);
            }
            break;
        }
    }

    return { text: $t('%aKV', { paymentMethod: PaymentMethodHelper.getName(paymentMethod) }), type: 'error' };
}

const enableMandates = computed({
    get: () => {
        return props.config.enableMandates;
    },
    set: (enableMandates) => {
        if (enableMandates === props.config.enableMandates) {
            return;
        }
        if (!enableMandates) {
            CenteredMessage.confirm({
                title: $t('%1Si'),
                description: $t('%1Q8'),
                requireCheckbox: $t('%1Sc'),
                confirmText: $t('%1TV'),
                destructive: true,
            }).then((confirmed) => {
                if (confirmed) {
                    patchConfig(PaymentConfiguration.patch({
                        enableMandates,
                    }));
                }
            }).catch(reportCaughtException('browser.dashboard.edit_payment_methods_box'));
            return;
        }
        patchConfig(PaymentConfiguration.patch({
            enableMandates,
        }));
    },
});

const enableCredits = computed({
    get: () => props.config.enableCredits,
    set: enableCredits => patchConfig(PaymentConfiguration.patch({ enableCredits })),
});

// Administration cost
const fixed = computed({
    get: () => {
        return props.config.administrationFee.fixed;
    },
    set: (value) => {
        patchConfig(PaymentConfiguration.patch({
            administrationFee: AdministrationFeeSettings.patch({
                fixed: value,
            }),
        }));
    },
});

const percentage = computed({
    get: () => {
        return props.config.administrationFee.percentage;
    },
    set: (value) => {
        patchConfig(PaymentConfiguration.patch({
            administrationFee: AdministrationFeeSettings.patch({
                percentage: Math.min(10000, Math.max(0, value)),
            }),
        }));
    },
});

const zeroIfZero = computed({
    get: () => {
        return props.config.administrationFee.zeroIfZero;
    },
    set: (value) => {
        patchConfig(PaymentConfiguration.patch({
            administrationFee: AdministrationFeeSettings.patch({
                zeroIfZero: value,
            }),
        }));
    },
});

const exampleAdministrationFeeValue1 = 5_0000;
const exampleAdministrationFee1 = computed(() => {
    return props.config.administrationFee.calculate(exampleAdministrationFeeValue1);
});

const exampleAdministrationFeeValue2 = computed(() => {
    if (zeroIfZero.value) {
        return 0;
    }
    return 10_0000;
});

const exampleAdministrationFee2 = computed(() => {
    return props.config.administrationFee.calculate(exampleAdministrationFeeValue2.value);
});

const transferTypes = computed(() => {
    return [
        {
            value: TransferDescriptionType.Structured,
            name: $t('%2z'),
        },
        {
            value: TransferDescriptionType.Reference,
            name: props.type === 'registration' ? $t('%JG') : $t('%xA'),
        },
        {
            value: TransferDescriptionType.Fixed,
            name: $t('%JI'),
        },
    ];
});

const prefix = computed(() => {
    return props.config.transferSettings.prefix;
});

</script>
