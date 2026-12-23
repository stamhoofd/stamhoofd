<template>
    <SaveView :loading="saving" :disabled="!hasChanges" :loading-view="loadingStripeAccounts || checkingStripeReturn" :title="$t(`%40`)" @save="save">
        <h1>
            {{ $t('%40') }}
        </h1>

        <p>{{ $t('%NY') }} <a class="inline-link" :href="$domains.getDocs('stripe')" target="_blank">{{ $t('%K') }}</a><span v-if="mollieEnabled">{{ ' ' + $t('%GT') }} <a class="inline-link" :href="$domains.getDocs('mollie')" target="_blank">{{ $t('%1Ox') }}</a></span>  {{ $t('%NZ') }} <a class="inline-link" :href="$domains.getDocs('bancontact')" target="_blank">{{ $t('%19t') }}</a>.</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <template v-if="isBuckarooActive">
            <hr>
            <h2>
                {{ $t('%Na') }}
            </h2>

            <p v-if="isBuckarooActive" class="success-box">
                {{ $t('%Nb') }} {{ buckarooPaymentMethodsString }}
            </p>
        </template>

        <p v-if="hasDuplicateNames" class="warning-box">
            {{ $t('%Nc') }}
        </p>

        <STMessageBox v-if="!stripeAccountsLoaded" variant="error">
            {{ $t('We konden je Stripe-accounts niet laden. Probeer het later opnieuw.') }}
            <template #button>
                <STButton variant="outline" size="small" icon="retry" :loading="retryingStripeAccounts" @click="retryStripeAccounts">
                    {{ $t('%1EU') }}
                </STButton>
            </template>
        </STMessageBox>

        <STList v-if="hasAccounts">
            <StripeAccountListItem
                v-for="account in stripeAccounts"
                :key="account.id"
                :account="account"
                :balance="stripeBalances.get(account.id)?.response"
                :disabled="creatingStripeAccount"
                :can-add-account="canCreateMultipleStripeAccounts"
                data-testid="stripe-account"
                @complete="openStripeForm(account)"
                @dashboard="openStripeDashboard(account.id)"
                @rename="renameStripeAccount(account)"
                @payment-methods="editStripePaymentMethods(account)"
                @duplicate="confirmDuplicateStripeAccount(account)"
                @delete="deleteStripeAccount(account)"
            />
            <MollieAccountListItem
                v-if="mollieOnboarding"
                v-model:selected-profile="selectedMollieProfile"
                :onboarding="mollieOnboarding"
                :account="mollieAccount"
                :profiles="mollieProfiles"
                :error-box="errors.errorBox"
                :loading="loadingMollie"
                :loading-details="loadingMollieAccount"
                data-testid="mollie-account"
                @dashboard="mollieDashboard"
                @reconnect="linkMollie(true)"
                @disconnect="disconnectMollie"
            />
            <PayconiqAccountListItem v-if="payconiqAccount" :account="payconiqAccount" data-testid="payconiq-account" @edit="editPayconiqAccount" @disconnect="deletePayconiqAccount" />
        </STList>
        <STMessageBox v-else-if="stripeAccountsLoaded">
            {{ $t('%1PK') }} <a class="inline-link" :href="$domains.getDocs('stripe')" target="_blank">{{ $t('%No') }}</a>
        </STMessageBox>

        <!-- Without the list, somebody could add an account that already exists -->
        <STButtonBar v-if="stripeAccountsLoaded">
            <STButton :variant="hasAccounts ? 'outline' : 'primary'" icon="add" :loading="creatingStripeAccount" data-testid="add-payment-account" @click="showAddMenu">
                {{ $t('Betaalaccount toevoegen') }}
            </STButton>
        </STButtonBar>

        <template v-if="isStamhoofd">
            <hr>
            <h2>
                {{ $t('%NU') }}
            </h2>

            <Checkbox v-model="useTestPayments">
                {{ $t('%NV') }}
            </Checkbox>

            <Checkbox v-model="enableBuckaroo">
                {{ $t('%O4') }}
            </Checkbox>

            <div v-if="enableBuckaroo" class="split-inputs">
                <div>
                    <STInputBox error-fields="buckarooSettings.key" :error-box="errors.errorBox" class="max" :title="$t(`%2G`)">
                        <input v-model="buckarooKey" class="input" type="text" :placeholder="$t(`%2G`)">
                    </STInputBox>
                    <p class="style-description-small">
                        {{ $t('%O5') }}
                    </p>
                </div>
                <div>
                    <STInputBox error-fields="buckarooSettings.secret" :error-box="errors.errorBox" class="max" :title="$t(`%Y`)">
                        <input v-model="buckarooSecret" class="input" type="text" :placeholder="$t(`%Y`)">
                    </STInputBox>
                    <p class="style-description-small">
                        {{ $t('%O6') }}
                    </p>
                </div>
            </div>

            <hr v-if="stripeAccounts.length">

            <code v-for="account of stripeAccounts" :key="'code-'+account.id" class="style-code" v-text="formatJson(account.meta.blob)" />
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import { ComponentWithProperties, NavigationController, useDismiss, usePresent, useUrl } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import { usePatch } from '@stamhoofd/components/hooks/usePatch';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu';
import { CenteredMessage, CenteredMessageButton } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { UrlHelper } from '@stamhoofd/networking/UrlHelper';
import { usePatchOrganization } from '@stamhoofd/components/organizations/usePatchOrganization';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { Request } from '@stamhoofd/common-networking';
import type { MollieProfile, StripeAccount } from '@stamhoofd/structures';
import { BuckarooSettings, CheckMollieResponse, Organization, OrganizationPrivateMetaData, PayconiqAccount, PaymentMethod } from '@stamhoofd/structures';
import type { MollieAccount } from '@stamhoofd/structures/MollieAccount.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import bancontactPayLogo from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import mollieLogo from '@stamhoofd/assets/images/partners/icons/mollie-square.png';
import stripeLogo from '@stamhoofd/assets/images/partners/icons/stripe-square.svg';
import { GetMollieDashboardResponse } from '@stamhoofd/structures/endpoints/GetMollieDashboardResponse.js';
import { MollieRequiredScopes } from '@stamhoofd/structures/MollieScopes.js';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import useIsStamhoofd from '../../../composables/useIsStamhoofd';
import MollieAccountListItem from './payment-accounts/MollieAccountListItem.vue';
import PayconiqAccountListItem from './payment-accounts/PayconiqAccountListItem.vue';
import StripeAccountListItem from './payment-accounts/StripeAccountListItem.vue';
import { useStripeAccounts } from './payment-accounts/useStripeAccounts';
import { removeExpiredStripeDraft } from './payment-accounts/stripeDraftStorage';
import { useStripeReturn } from './payment-accounts/useStripeReturn';

const errors = useErrors();
const saving = ref(false);
const loadingMollie = ref(false);
const retryingStripeAccounts = ref(false);
const mollieProfiles = ref<MollieProfile[]>([]);
const mollieAccount = ref<MollieAccount | null>(null);
/** Only the first time, because the name and profiles change the layout. */
const loadingMollieAccount = ref(false);
const organization = useRequiredOrganization();
const patchOrganization = usePatchOrganization();
const owner = useRequestOwner();
const context = useContext();
const dismiss = useDismiss();
const present = usePresent();
const url = useUrl();

const {
    accounts: stripeAccounts,
    balances: stripeBalances,
    isLoading: loadingStripeAccounts,
    isLoaded: stripeAccountsLoaded,
    isCreating: creatingStripeAccount,
    load: loadStripeAccounts,
    reload: reloadStripeAccount,
    create: createStripeAccount,
    openForm: openStripeForm,
    requestFormUrl: requestStripeFormUrl,
    openDashboard: openStripeDashboard,
    duplicate: duplicateStripeAccount,
    rename: saveStripeAccountName,
    createStandard: createStandardStripeAccount,
    setPaymentMethods: saveStripePaymentMethods,
    remove: removeStripeAccount,
} = useStripeAccounts((accountId) => {
    const helper = new UrlHelper();
    // Override domain (required for native app)
    helper.setDomain(patchedOrganization.value.dashboardDomain);
    if (accountId) {
        helper.setPath(helper.path.replace(/\/$/, '') + '/stripe/' + accountId);
    }
    return helper.getFullHref();
});

const { isChecking: checkingStripeReturn, handleReturn: handleStripeReturn } = useStripeReturn({
    reload: reloadStripeAccount,
    requestFormUrl: requestStripeFormUrl,
});

const { patched: patchedOrganization, patch: organizationPatch, hasChanges, addPatch, reset: resetPatch } = usePatch(organization);

const selectedMollieProfile = computed({
    get: () => patchedOrganization.value.privateMeta?.mollieProfile?.id ?? null,
    set: (id: string | null) => {
        const profile = mollieProfiles.value.find(p => p.id === id);
        addPatch({
            privateMeta: OrganizationPrivateMetaData.patch({
                mollieProfile: profile ?? null,
            }),
        });
    },
});

const canCreateMultipleStripeAccounts = computed(() => {
    // Check if all current stripe accounts are connected
    return stripeAccounts.value.every(a => (a.meta.charges_enabled && a.meta.payouts_enabled) || (a.meta.details_submitted));
});

const isBelgium = computed(() => {
    return patchedOrganization.value.address.country === Country.Belgium;
});

const isStamhoofd = useIsStamhoofd();

function formatJson(blob: any) {
    return JSON.stringify(blob, null, 2);
}

const payconiqAccount = computed(() => {
    return patchedOrganization.value.privateMeta?.payconiqAccounts[0] ?? null;
});

const enableBuckaroo = computed({
    get: () => (patchedOrganization.value.privateMeta?.buckarooSettings ?? null) !== null,
    set: (enable: boolean) => {
        addPatch({
            privateMeta: OrganizationPrivateMetaData.patch({
                buckarooSettings: enable ? BuckarooSettings.create({}) : null,
            }),
        });
    },
});

const buckarooKey = computed({
    get: () => patchedOrganization.value.privateMeta?.buckarooSettings?.key ?? '',
    set: (key: string) => {
        addPatch({
            privateMeta: OrganizationPrivateMetaData.patch({
                buckarooSettings: BuckarooSettings.patch({
                    key,
                }),
            }),
        });
    },
});

const buckarooSecret = computed({
    get: () => patchedOrganization.value.privateMeta?.buckarooSettings?.secret ?? '',
    set: (secret: string) => {
        addPatch({
            privateMeta: OrganizationPrivateMetaData.patch({
                buckarooSettings: BuckarooSettings.patch({
                    secret,
                }),
            }),
        });
    },
});

const mollieEnabled = !!STAMHOOFD.MOLLIE_CLIENT_ID;

// Buckaroo replaces Mollie
const mollieOnboarding = computed(() => enableBuckaroo.value ? null : (organization.value.privateMeta?.mollieOnboarding ?? null));

const hasAccounts = computed(() => stripeAccounts.value.length > 0 || !!mollieOnboarding.value || !!payconiqAccount.value);

const payconiqActive = computed(() => (patchedOrganization.value.privateMeta?.payconiqApiKey ?? '').length > 0);

const isBuckarooActive = computed(() => enableBuckaroo.value && (patchedOrganization.value.privateMeta?.buckarooSettings?.key ?? '').length > 0 && (patchedOrganization.value.privateMeta?.buckarooSettings?.secret ?? '').length > 0);

const buckarooPaymentMethodsString = computed(() => {
    let methods = buckarooPaymentMethods.value;

    if (payconiqActive.value) {
        // Remove Payconiq if has direct link
        methods = methods.filter(m => m !== PaymentMethod.Payconiq);
    }
    return Formatter.joinLast(methods, ', ', ' en ');
});

const buckarooPaymentMethods = computed(() => {
    return patchedOrganization.value.privateMeta?.buckarooSettings?.paymentMethods ?? [];
});

const useTestPayments = computed({
    get: () => patchedOrganization.value.privateMeta?.useTestPayments ?? STAMHOOFD.environment !== 'production',
    set: (useTestPayments: boolean) => {
        addPatch({
            privateMeta: OrganizationPrivateMetaData.patch({
                // Only save non default value
                useTestPayments: STAMHOOFD.environment !== 'production' === useTestPayments ? null : useTestPayments,
            }),
        });
    },
});

async function save() {
    if (saving.value) {
        return;
    }

    errors.errorBox = null;
    if (!await errors.validator.validate()) {
        return;
    }

    saving.value = true;

    try {
        await saveOrganization(organizationPatch.value);
        resetPatch();
        Toast.success($t('%HA')).show();
        dismiss({ force: true }).catch(reportCaughtException('browser.navigation.dismiss'));
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }

    saving.value = false;
}

async function shouldNavigateAway() {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
}

async function linkMollie(skipWarning = false) {
    if (!skipWarning) {
        if (!await CenteredMessage.confirm({
            title: $t('%1Pe'),
            confirmText: $t('%1Oj'),
            description: $t('%1PR'),
            docs: LocalizedDomains.getDocs('mollie'),
            requireCheckbox: $t('%ZmN'),
            availabilityDelay: 2_000,
        })) {
            return;
        }
    }

    // Start oauth flow
    const client_id = STAMHOOFD.MOLLIE_CLIENT_ID;
    if (!client_id) {
        new Toast($t('%a7k'), 'error red').show();
        return;
    }
    const bytes = crypto.getRandomValues(new Uint8Array(64));
    const state = btoa(String.fromCharCode(...bytes));
    await Storage.keyValue.setItem('mollie-saved-state', state);
    // Save the current url to redirect to after the /oauth/mollie
    const realRedirectUrl = new URL(window.location.href);
    realRedirectUrl.pathname = realRedirectUrl.pathname + '/oauth/mollie';
    await Storage.keyValue.setItem('mollie-saved-redirect-url', realRedirectUrl.pathname);

    const scope = MollieRequiredScopes.join(' ');
    const url = 'https://www.mollie.com/oauth2/authorize?client_id=' + encodeURIComponent(client_id) + '&state=' + encodeURIComponent(state) + '&scope=' + encodeURIComponent(scope) + '&response_type=code&approval_prompt=force&locale=nl_BE';

    window.location.href = url;
}

async function disconnectMollie() {
    if (await CenteredMessage.confirm({
        title: $t('%a1g'),
        confirmText: $t('%1Ap'),
        description: $t('Je kan daarna geen betalingen meer ontvangen via Mollie. Vink eerst de betaalmethodes uit bij webshops en inschrijvingen die Mollie gebruiken, of kies daar een ander betaalaccount. Anders mislukken nieuwe betalingen. Je Mollie-account blijft bestaan en kan je later opnieuw koppelen.'),
    })) {
        try {
            const response = await context.value.authenticatedServer.request({
                method: 'POST',
                path: '/mollie/disconnect',
                decoder: Organization as Decoder<Organization>,
                owner,
                shouldRetry: false,
            });

            organizationChanges++;
            context.value.updateOrganization(response.data);
            new Toast($t('Mollie is losgekoppeld'), 'success green').show();
        } catch (e) {
            Toast.fromError(e).show();
        }
    }
}

async function doLinkMollie(code: string, state: string) {
    const toast = new Toast($t('Koppelen...'), 'spinner').setHide(null).show();

    try {
        const savedState = await Storage.keyValue.getItem('mollie-saved-state');
        if (savedState !== state) {
            throw new SimpleError({
                code: 'state_verification_failed',
                message: 'State is not the same',
                human: $t('Er ging iets mis bij het koppelen. Een onbekende pagina probeerde Mollie te koppelen. Contacteer ons via {email} als je Mollie probeert te koppelen en het blijft mislukken.', { email: $t('%2a') }),
            });
        }
        const isReconnect = !!mollieOnboarding.value;
        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/mollie/connect',
            body: {
                code,
            },
            decoder: Organization as Decoder<Organization>,
            owner,
            shouldRetry: false,
        });

        organizationChanges++;
        context.value.updateOrganization(response.data);
        toast.hide();
        // The payment methods can't be enabled before Mollie accepts payments
        if (!isReconnect && response.data.privateMeta?.mollieOnboarding?.canReceivePayments) {
            // Webshops and registrations with a Stripe account keep using it
            const text = stripeAccounts.value.length
                ? $t('Mollie is gekoppeld. Kies Mollie als betaalaccount bij je webshops en inschrijvingen, en vink daar de betaalmethodes aan.')
                : $t('Mollie is gekoppeld. Vink nu de betaalmethodes aan bij je webshops en inschrijvingen.');
            Toast.success(text).setHide(15_000).show();
        } else {
            Toast.success($t('Mollie is gekoppeld')).show();
        }
        await Storage.keyValue.removeItem('mollie-saved-state');
        await Storage.keyValue.removeItem('mollie-saved-redirect-url');
    } catch (e) {
        reportBrowserException('browser.dashboard.payment_settings_view', e);
        console.error(e);
        toast.hide();
        Toast.fromError(e).show();
    }

    updateMollie().catch(reportCaughtException('browser.dashboard.payment_settings_view'));
}

onMounted(() => {
    removeExpiredStripeDraft().catch(reportCaughtException('browser.dashboard.payment_settings_view'));

    const mollieMatch = url.match('/oauth/mollie');
    if (mollieMatch) {
        const code = mollieMatch.query.get('code');
        const state = mollieMatch.query.get('state');

        if (code && state) {
            doLinkMollie(code, state).catch(reportCaughtException('browser.dashboard.payment_settings_view'));
        } else {
            const error = mollieMatch.query.get('error') ?? '';
            if (error) {
                new Toast($t('Koppelen mislukt'), 'error red').show();
            }
            updateMollie().catch(reportCaughtException('browser.dashboard.payment_settings_view'));
        }
    } else {
        if (patchedOrganization.value.privateMeta && patchedOrganization.value.privateMeta.mollieOnboarding) {
            loadingMollieAccount.value = true;
            updateMollie().catch(reportCaughtException('browser.dashboard.payment_settings_view')).finally(() => {
                loadingMollieAccount.value = false;
            });
        }
    }
    const stripeMatch = url.match<{ accountId: string }>('/stripe/@accountId', { accountId: String });
    if (stripeMatch) {
        handleStripeReturn(stripeMatch.params.accountId).catch(reportCaughtException('browser.dashboard.payment_settings_view'));
    }
    doRefresh();
    refreshOnReturn();
});

function doRefresh() {
    loadStripeAccounts().catch(reportCaughtException('browser.dashboard.payment_settings_view'));
}

async function retryStripeAccounts() {
    retryingStripeAccounts.value = true;
    await loadStripeAccounts();
    retryingStripeAccounts.value = false;
}

function refreshWhenVisible() {
    // Leaving the tab also fires this event: only refresh when the user comes back
    if (document.visibilityState !== 'visible') {
        return;
    }
    doRefresh();
    if (mollieOnboarding.value) {
        updateMollie({ showError: false }).catch(reportCaughtException('browser.dashboard.payment_settings_view'));
    }
}

function refreshOnReturn() {
    document.addEventListener('visibilitychange', refreshWhenVisible);
}

const hasDuplicateNames = computed(() => {
    for (const account of stripeAccounts.value) {
        if (stripeAccounts.value.find(a => a.id !== account.id && a.name === account.name)) {
            return true;
        }
    }
    return false;
});

function showAddMenu(event: MouseEvent) {
    const methods = isBelgium.value ? $t('Bancontact, iDEAL en kredietkaart') : $t('iDEAL en kredietkaart');
    let stripeDescription = methods + '. ' + $t('Snelst en meest gebruikt.');
    if (!canCreateMultipleStripeAccounts.value) {
        stripeDescription = $t('Vervolledig of verwijder eerst je bestaande Stripe-account.');
    } else if (stripeAccounts.value.length) {
        stripeDescription = $t('Extra account, bijvoorbeeld voor een andere bankrekening.');
    }
    const items = [
        new ContextMenuItem({
            name: $t('%K'),
            description: stripeDescription,
            image: stripeLogo,
            disabled: !canCreateMultipleStripeAccounts.value,
            action: () => {
                addStripeAccount().catch(reportCaughtException('browser.dashboard.payment_settings_view'));
            },
        }),
    ];

    if (mollieEnabled && !enableBuckaroo.value && !mollieOnboarding.value) {
        items.push(new ContextMenuItem({
            name: $t('%1Ox'),
            description: methods + '. ' + $t('Europees en soms goedkoper.'),
            image: mollieLogo,
            action: () => {
                linkMollie().catch(reportCaughtException('browser.dashboard.payment_settings_view'));
            },
        }));
    }

    if (!payconiqAccount.value) {
        items.push(new ContextMenuItem({
            name: $t('%1cA'),
            description: $t('Enkel voor de app, vroeger Payconiq. Je hebt een API-key nodig.'),
            image: bancontactPayLogo,
            action: () => {
                editPayconiqAccount();
            },
        }));
    }

    new ContextMenu([items]).show({ button: event.currentTarget as HTMLElement, yOffset: 5 }).catch(reportCaughtException('browser.navigation.context_menu'));
}

async function savePayconiqAccounts(accounts: PayconiqAccount[]) {
    await saveOrganization(Organization.patch({
        privateMeta: OrganizationPrivateMetaData.patch({
            payconiqAccounts: accounts as any,
        }),
    }));
}

function editPayconiqAccount() {
    const isNew = !payconiqAccount.value;
    CenteredMessage.prompt({
        title: isNew ? $t('Bancontact Pay | Wero koppelen') : $t('API-key wijzigen'),
        description: isNew
            ? $t('Vul je API-key in om betalingen rechtstreeks via Bancontact Pay | Wero te ontvangen.')
            : $t('Nieuwe betalingen via Bancontact Pay | Wero gebruiken meteen de nieuwe API-key.'),
        docs: LocalizedDomains.getDocs('payconiq'),
        confirmText: isNew ? $t('%Zve') : $t('%1Op'),
        input: {
            label: $t('%K9'),
            placeholder: '00000000-0000-0000-0000-000000000000',
        },
        action: async (apiKey) => {
            // The backend validates the key
            await savePayconiqAccounts([PayconiqAccount.create({ apiKey })]);
            if (isNew) {
                Toast.success($t('Bancontact Pay | Wero is gekoppeld. Vink de betaalmethode nu aan bij je webshops en inschrijvingen.')).setHide(15_000).show();
            } else {
                Toast.success($t('%HA')).show();
            }
        },
    });
}

async function deletePayconiqAccount() {
    if (!await CenteredMessage.confirm({
        title: $t('Bancontact Pay | Wero loskoppelen?'),
        confirmText: $t('Loskoppelen'),
        description: $t('Je kan daarna geen betalingen meer ontvangen via deze koppeling. Vink Bancontact Pay | Wero eerst uit bij je webshops en inschrijvingen. Anders mislukken nieuwe betalingen.'),
        destructive: true,
    })) {
        return;
    }

    try {
        await savePayconiqAccounts([]);
        Toast.success($t('%HA')).show();
    } catch (e) {
        reportBrowserException('browser.dashboard.payment_settings_view', e);
        Toast.fromError(e).show();
    }
}

function renameStripeAccount(account: StripeAccount) {
    CenteredMessage.prompt({
        title: $t('Weergavenaam wijzigen'),
        description: $t('Met deze naam herken je het account in Stamhoofd en Stripe.'),
        confirmText: $t('%1Op'),
        input: {
            label: $t('Weergavenaam'),
            value: account.name,
        },
        action: async (name) => {
            await saveStripeAccountName(account, name);
            Toast.success($t('%HA')).show();
        },
    });
}

async function editStripePaymentMethods(account: StripeAccount) {
    await present({
        components: [
            AsyncComponent(() => import('./payment-accounts/EditStripePaymentMethodsView.vue'), {
                account,
                saveHandler: async (paymentMethods: PaymentMethod[]) => {
                    const hasNewMethod = paymentMethods.some(m => !account.requestedPaymentMethods.includes(m));
                    const updated = await saveStripePaymentMethods(account, paymentMethods);
                    if (hasNewMethod && updated.canCompleteData && updated.meta.details_submitted) {
                        askToCompleteStripe(updated);
                    } else {
                        Toast.success($t('%HA')).show();
                    }
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

function askToCompleteStripe(account: StripeAccount) {
    new CenteredMessage($t('Nog één stap bij Stripe'), $t('Je wijziging is opgeslagen. Stripe heeft nog extra gegevens nodig voor het de nieuwe betaalmethode activeert.'))
        .addButton(reactive(new CenteredMessageButton($t('Doorgaan naar Stripe'), {
            action: () => openStripeForm(account),
        })))
        .addCloseButton($t('Later'))
        .show();
}

function confirmDuplicateStripeAccount(account: StripeAccount) {
    const steps = [
        $t('We maken een nieuw account aan en openen Stripe.'),
        $t('Log bij Stripe in met hetzelfde e-mailadres als bij dit account.'),
        $t('Kies de vereniging of het bedrijf waarvan je de gegevens wilt overnemen.'),
        $t('Vul de website en activiteit van het nieuwe account in.'),
    ];
    const description = [
        $t('Zo neem je de gegevens over die Stripe al heeft nagekeken:'),
        steps.map((step, index) => `${index + 1}. ${step}`).join('\n'),
    ].join('\n\n');

    new CenteredMessage($t('Account dupliceren'), description)
        // Reactive, so the dialog follows the loading state
        .addButton(reactive(new CenteredMessageButton($t('%1Pj'), {
            action: () => duplicateStripeAccount(account.id),
        })))
        .addCloseButton($t('%1Lh'))
        .show();
}

async function addStripeAccount() {
    await present({
        components: [
            AsyncComponent(() => import('./payment-accounts/StripeOnboardingView.vue'), {
                root: new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('./payment-accounts/StripeCompanyView.vue'), {
                        createHandler: createStripeAccount,
                        patchOrganizationHandler: saveOrganization,
                        // Otherwise every account is already a standard account
                        createStandardHandler: STAMHOOFD.STRIPE_CONNECT_METHOD === 'express' ? createStandardStripeAccount : null,
                        mollieAccount: mollieAccount.value,
                    }),
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function deleteStripeAccount(account: StripeAccount) {
    if (!account.canDelete && !isStamhoofd.value) {
        new CenteredMessage(
            $t('Je kan een actief Stripe-account niet zelf verwijderen'),
            $t('Er kunnen nog betalingen of uitbetalingen lopen. Mail naar {email} als je dit account niet meer gebruikt.', { email: $t('%2a') }),
        ).addCloseButton().show();
        return;
    }

    const waitingAmount = stripeBalances.value.get(account.id)?.response?.waitingAmount ?? null;
    let description = $t('%1Fc');
    if (waitingAmount !== null && waitingAmount > 0) {
        description = $t('Er staat nog {price} in wacht op dit account. Zorg eerst dat dit bedrag uitbetaald is. Je kan dit niet ongedaan maken.', { price: Formatter.price(waitingAmount) });
    } else if (waitingAmount === null && account.meta.details_submitted) {
        description = $t('We weten niet of er nog geld in wacht staat op dit account. Kijk dat eerst na in je Stripe Dashboard. Je kan dit niet ongedaan maken.');
    }

    if (!(await CenteredMessage.confirm({
        title: account.name ? $t('%Zn2', { name: account.name }) : $t('%1ZI'),
        confirmText: $t('%CJ'),
        description,
        destructive: true,
        availabilityDelay: 2_000,
    }))) {
        return;
    }

    await removeStripeAccount(account.id);
}

/** Raised by every change of the organization, because a check that was already running answers with old data. */
let organizationChanges = 0;

async function saveOrganization(patch: AutoEncoderPatchType<Organization>) {
    await patchOrganization(patch, { cancelOnUnmount: false });
    organizationChanges++;
}

/** Checks can overlap: only the answer to the last one counts. */
let lastMollieCheck = 0;

async function updateMollie({ showError = true } = {}) {
    const id = ++lastMollieCheck;
    const changes = organizationChanges;
    let data: CheckMollieResponse | null = null;
    let error: unknown = null;
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/mollie/check',
            decoder: CheckMollieResponse as Decoder<CheckMollieResponse>,
            shouldRetry: false,
            owner,
        });
        data = response.data;
    } catch (e) {
        if (Request.isAbortError(e)) {
            // The view was closed
            return;
        }
        reportBrowserException('browser.dashboard.payment_settings_view', e);
        console.error(e);
        error = e;
    }

    if (id !== lastMollieCheck) {
        // A newer check is running
        return;
    }
    if (changes !== organizationChanges) {
        if (mollieOnboarding.value) {
            await updateMollie({ showError });
        }
        return;
    }
    if (!data) {
        if (showError) {
            Toast.fromError(error).show();
        }
        return;
    }

    context.value.updateOrganization(data.organization);
    // Keep what we already know when Mollie only returned the status
    if (data.profiles.length || !mollieOnboarding.value) {
        mollieProfiles.value = data.profiles;
    }
    if (data.account || !mollieOnboarding.value) {
        mollieAccount.value = data.account;
    }
}

async function mollieDashboard() {
    if (loadingMollie.value) {
        return;
    }
    loadingMollie.value = true;

    const tab = (AppManager.shared.isNative ? null : window.open('about:blank'));

    if (!tab && !AppManager.shared.isNative) {
        loadingMollie.value = false;
        new Toast($t('Je browser blokkeerde het nieuwe tabblad. Sta pop-ups toe en probeer opnieuw.'), 'error red').show();
        return;
    }

    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/mollie/dashboard',
            shouldRetry: false,
            owner,
            decoder: GetMollieDashboardResponse as Decoder<GetMollieDashboardResponse>,
        });

        if (AppManager.shared.isNative) {
            window.open(response.data.url);
        } else {
            tab!.location = response.data.url;
            tab!.focus();
        }
    } catch (e) {
        tab?.close();
        errors.errorBox = new ErrorBox(e);
        if ((isSimpleError(e) || isSimpleErrors(e)) && e.hasCode('not_yet_linked')) {
            await updateMollie();
        }
    }

    loadingMollie.value = false;
}

onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', refreshWhenVisible);
});

defineExpose({
    shouldNavigateAway,
});
</script>
