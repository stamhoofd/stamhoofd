<template>
    <div id="settings-view" class="st-view background">
        <STNavigationBar :title="$t(`%xU`)" />

        <main>
            <h1>
                {{ $t('%xU') }}
            </h1>

            <BillingWarningBox />

            <StripeWarningBox @open="$navigate(Routes.PaymentAccounts)" />

            <MollieAccountWarningBox @open="$navigate(Routes.PaymentAccounts)" />

            <STList class="illustration-list">
                <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.General)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/flag.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%Lb') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%Of') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.Personalization)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/palette.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%ty') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%Og') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.Admins)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/admin.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%K5') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%Oi') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="!isPlatform" :selectable="true" class="left-center" @click="$navigate(Routes.Privacy)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/privacy-policy.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%Oj') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%Ok') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.PaymentAccounts)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/creditcards.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%40') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%3z') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="isShowPremises" :selectable="true" class="left-center" @click="$navigate(Routes.Premises)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/house.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%6c') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%Ol') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="organization?.meta.invoicesEnabled" :selectable="true" class="left-center" @click="$navigate(Routes.Invoices)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/transfer-outgoing.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%1Rg') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%1Rv') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="membersPackage" :selectable="true" class="left-center" @click="$navigate(Routes.Members)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/group.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%Om') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%1Zd') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>

            <hr>
            <h2>{{ $t('%1EO') }}</h2>

            <STList class="illustration-list">
                <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.EmailSettings)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/email.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%1EJ') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%Ov') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem :selectable="true" class="left-center" data-testid="OpenEmailTemplatesSettingsButton" @click="$navigate(Routes.EmailTemplates)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/email-template.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%1DD') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%HO') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="membersPackage" :selectable="true" class="left-center" @click="$navigate(Routes.BalanceNotifications)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/notifications.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%HH') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%Ow') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>

            <template v-if="$feature('sso')">
                <hr>
                <h2>{{ $t('%HQ') }}</h2>
                <STList class="illustration-list">
                    <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.SingleSignOn)">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/lock.svg">
                        </template>
                        <h2 class="style-title-list">
                            {{ $t('%2b') }}
                        </h2>
                        <p class="style-description-small">
                            {{ $t('%1bH') }}
                        </p>
                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>
                </STList>
            </template>

            <hr>
            <h2>{{ $t('%ZvE') }}</h2>
            <STList class="illustration-list">
                <STListItem :selectable="true" class="left-center" data-testid="open-mailchimp-settings" @click="$navigate(Routes.Mailchimp)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/partners/mailchimp/mailchimp.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('%Zuo') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%ZuM') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="showBelcotax" :selectable="true" class="left-center" data-testid="open-belcotax-settings" @click="$navigate(Routes.Belcotax)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/company.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('Belcotax') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('Fiscale attesten automatisch doorsturen naar FOD Financiën') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>

                <STListItem v-if="uitpasAvailable" :selectable="true" class="left-center" @click="$navigate(Routes.Uitpas)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/uitpas.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ true ? $t('%1Bf') : $t('%1Bg') }}
                    </h2>
                    <p class="style-description-small">
                        {{ $t('%1Bh') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>

            <template v-if="!salesDisabled">
                <hr>
                <h2>{{ $t('%q') }}</h2>
                <STList class="illustration-list">
                    <STListItem v-if="!isPlatform" :selectable="true" class="left-center" data-testid="open-packages-button" @click="$navigate(Routes.Packages)">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/stock.svg">
                        </template>
                        <h2 class="style-title-list">
                            {{ $t('%1HV') }}
                        </h2>
                        <p class="style-description-small">
                            {{ $t('%1HW') }}
                        </p>
                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>

                    <STListItem v-if="!isPlatform" :selectable="true" class="left-center" @click="$navigate(Routes.PaymentSettings)">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/transfer.svg">
                        </template>
                        <h2 class="style-title-list">
                            {{ $t('%1S7') }}
                        </h2>
                        <p class="style-description-small">
                            {{ $t('%1UG') }}
                        </p>
                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>

                    <STListItem v-if="!isPlatform" :selectable="true" class="left-center" @click="$navigate(Routes.Referrals)">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/credits.svg">
                        </template>
                        <h2 class="style-title-list">
                            {{ $t("%5R") }}
                        </h2>
                        <p class="style-description-small">
                            {{ $t('%Ox') }}
                        </p>
                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>

                    <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.Labs)">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/experiment.svg">
                        </template>
                        <h2 class="style-title-list">
                            {{ $t('%HD') }}
                        </h2>
                        <p class="style-description-small">
                            {{ $t('%HR') }}
                        </p>
                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>
                </STList>
            </template>
        </main>
    </div>
</template>

<script lang="ts" setup>

import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useDocumentTemplatesObjectFetcher } from '@stamhoofd/components/fetchers/useDocumentTemplatesObjectFetcher.ts';
import { useFeatureFlagComputed } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { useMembersPackage } from '@stamhoofd/components/hooks/useMembersPackage.ts';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { useSalesDisabled } from '@stamhoofd/components/hooks/useSalesDisabled.ts';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import MollieAccountWarningBox from '@stamhoofd/components/mollie/MollieAccountWarningBox.vue';
import StripeWarningBox from '@stamhoofd/components/stripe/StripeWarningBox.vue';

import type { AutoEncoderPatchType, ConvertArrayToPatchableArray, Decoder } from '@stamhoofd/common-encoding';
import { defineRoutes, useNavigate } from '@stamhoofd/browser-navigation';

import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import type { LoginMethodConfig } from '@stamhoofd/structures';
import useUitpasAvailable from '../../../composables/useUitpasAvailable.ts';
import { CountFilteredRequest, DataPermissionsSettings, DetailedPayableBalance, EmailTemplate, EmailTemplateType, FinancialSupportSettings, getDataPermissionSettingsOrDefault, getFinancialSupportSettingsOrDefault, LoginMethod, LoginProviderType, Organization, OrganizationMetaData } from '@stamhoofd/structures';
import { BelcotaxFeatureFlag } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { computed, onActivated, onDeactivated, ref, watch } from 'vue';

import { usePatchOrganization } from '@stamhoofd/components/organizations/usePatchOrganization.ts';
import BillingWarningBox from './packages/BillingWarningBox.vue';

enum Routes {
    General = 'algemeen',
    Personalization = 'personaliseren',
    Privacy = 'privacy',
    PaymentAccounts = 'betaal-accounts',
    Admins = 'beheerders',
    EmailTemplates = 'email-templates',
    EmailSettings = 'emailadressen',
    SingleSignOn = 'sso',
    Packages = 'functionaliteiten',
    PaymentSettings = 'betalingen',
    Referrals = 'referrals',
    Labs = 'experimenten',
    Premises = 'lokalen',
    BalanceNotifications = 'openstaande-bedragen-notificaties',
    Members = 'ledenadministratie',
    Uitpas = 'uitpas',
    OrganizationRegistrationPeriods = 'werkjaren',
    FinancialSupport = 'financiele-ondersteuning',
    DataPermissions = 'toestemming-gegevensverzameling',
    Invoices = 'uitgaande-facturen',
    Mailchimp = 'mailchimp',
    Belcotax = 'belcotax',
}

const isPlatform = STAMHOOFD.userMode === 'platform';
const $organizationManager = useOrganizationManager();
const platform = usePlatform();
const organization = useRequiredOrganization();
const patchOrganization = usePatchOrganization();
const uitpasAvailable = useUitpasAvailable();
const belcotaxFeature = useFeatureFlagComputed(BelcotaxFeatureFlag);
const documentTemplatesFetcher = useDocumentTemplatesObjectFetcher();
const hasBelcotaxTemplate = ref(false);
const showBelcotax = computed(() => belcotaxFeature.value && hasBelcotaxTemplate.value);

/**
 * Only fiscal certificates from income year 2026 go through the Belcotax API (drafts included, so the
 * connection can be made before publishing)
 */
async function loadHasBelcotaxTemplate() {
    const count = await documentTemplatesFetcher.fetchCount(new CountFilteredRequest({
        filter: {
            type: 'fiscal',
            year: { $gte: 2026 },
            deletedAt: null,
        },
    }));
    hasBelcotaxTemplate.value = count > 0;
}

function updateHasBelcotaxTemplate() {
    if (belcotaxFeature.value) {
        loadHasBelcotaxTemplate().catch(reportCaughtException('browser.dashboard.settings_view'));
    }
}

watch(belcotaxFeature, updateHasBelcotaxTemplate, { immediate: true });

// The settings are kept alive below the other tabs, where a certificate can be added or deleted
let deactivated = false;
onDeactivated(() => {
    deactivated = true;
});
onActivated(() => {
    if (deactivated) {
        deactivated = false;
        updateHasBelcotaxTemplate();
    }
});

defineRoutes([
    {
        url: Routes.Belcotax,
        present: 'popup',
        component: async () => (await import('./BelcotaxSettingsView.vue')).default,
    },
    {
        url: Routes.Mailchimp,
        present: 'popup',
        component: async () => (await import('@stamhoofd/components/mailchimp/MailchimpSettingsView.vue')).default,
    },
    {
        url: Routes.General,
        component: async () => (await import('@stamhoofd/components/organizations/GeneralSettingsView.vue')).default,
        present: 'popup',
    },
    {
        url: Routes.Members,
        component: async () => (await import('./MembersSettingsView.vue')).default,
    },
    {
        url: Routes.Personalization,
        component: async () => (await import('./PersonalizeSettingsView.vue')).default,
        present: 'popup',
    },
    {
        url: Routes.Privacy,
        component: async () => (await import('./PrivacySettingsView.vue')).default,
        present: 'popup',
    },
    {
        url: Routes.PaymentAccounts,
        component: async () => (await import('./PaymentSettingsView.vue')).default,
        present: 'popup',
    },
    {
        url: Routes.Invoices,
        component: async () => (await import('./InvoiceSettingsView.vue')).default,
        present: 'popup',
    },
    {
        url: Routes.Admins,
        component: async () => (await import('@stamhoofd/components/admins/AdminsView.vue')).default,
    },
    {
        url: Routes.EmailTemplates,
        present: 'popup',
        component: async () => (await import('@stamhoofd/components/email/EditEmailTemplatesView.vue')).default,
        defaultProperties() {
            return {
                types: [...Object.values(EmailTemplateType)].filter((t) => {
                    return EmailTemplate.allowOrganizationLevel(t, organization.value, platform.value);
                }),
            };
        },
    },
    {
        url: Routes.EmailSettings,
        present: 'popup',
        component: async () => (await import('@stamhoofd/components/email/EmailSettingsView.vue')).default,
    },
    {
        url: Routes.SingleSignOn,
        present: 'popup',
        component: async () => (await import('@stamhoofd/components/auth/LoginMethodSettingsView.vue')).default,
        defaultProperties() {
            return {
                loginMethod: LoginMethod.SSO,
                title: $t('%2b'),
                configs: organization.value.meta.loginMethods,
                provider: LoginProviderType.SSO,
                showDisplaySettings: false,
                description: $t('%1bH'),
                saveHandler: async (loginMethods: ConvertArrayToPatchableArray<Map<LoginMethod, LoginMethodConfig>>) => {
                    await patchOrganization(Organization.patch({
                        meta: OrganizationMetaData.patch({
                            loginMethods,
                        }),
                    }));
                },
            };
        },
    },
    {
        url: Routes.Labs,
        present: 'popup',
        component: async () => (await import('./LabsView.vue')).default,
    },
    {
        url: Routes.Premises,
        present: 'popup',
        component: async () => (await import('./PremisesView.vue')).default,
    },
    {
        url: Routes.BalanceNotifications,
        present: 'popup',
        component: async () => (await import('./BalanceNotificationSettingsView.vue')).default,
    },
    {
        url: Routes.Uitpas,
        present: 'popup',
        component: async () => (await import('./UitpasSettingsView.vue')).default,
    },
    {
        url: Routes.OrganizationRegistrationPeriods,
        present: 'popup',
        component: async () => (await import('@stamhoofd/components/periods/EditRegistrationPeriodsView.vue')).default,
    },
    ...(!isPlatform
        ? [
                {
                    url: Routes.Packages,
                    present: 'popup' as const,
                    component: async () => (await import('./packages/PackageSettingsView.vue')).default,
                },
                {
                    url: Routes.Referrals,
                    present: 'popup' as const,
                    component: async () => (await import('./ReferralView.vue')).default,
                },
                {
                    url: Routes.PaymentSettings,
                    present: 'popup' as const,
                    component: async () => (await import('./BillingSettingsView.vue')).default,
                    async defaultProperties() {
                        const item = await loadPayableBalance();

                        return {
                            item,
                        };
                    },
                },
                {
                    name: Routes.FinancialSupport,
                    url: 'financiele-ondersteuning',
                    component: async () => (await import('@stamhoofd/components/records/FinancialSupportSettingsView.vue')).default,
                    defaultProperties() {
                        return {
                            financialSupport: getFinancialSupportSettingsOrDefault(platform.value, organization.value),
                            saveHandler: async (patch: AutoEncoderPatchType<FinancialSupportSettings>) => {
                                const isNew = !organization.value?.meta.financialSupport;
                                await patchOrganization(Organization.patch({
                                    meta: OrganizationMetaData.patch({
                                        financialSupport: isNew ? FinancialSupportSettings.create({}).patch(patch) : patch,
                                    }),
                                }), { cancelOnUnmount: false });
                                Toast.success($t('%HU')).show();
                            },
                        };
                    },
                    present: 'popup' as const,
                },
                {
                    name: Routes.DataPermissions,
                    url: 'toestemming-gegevensverzameling',
                    component: async () => (await import('@stamhoofd/components/records/DataPermissionSettingsView.vue')).default,
                    defaultProperties() {
                        return {
                            dataPermission: getDataPermissionSettingsOrDefault(platform.value, organization.value),
                            saveHandler: async (patch: AutoEncoderPatchType<DataPermissionsSettings>) => {
                                const isNew = !organization.value?.meta.dataPermission;
                                await patchOrganization(Organization.patch({
                                    meta: OrganizationMetaData.patch({
                                        dataPermission: isNew ? DataPermissionsSettings.create({}).patch(patch) : patch,
                                    }),
                                }), { cancelOnUnmount: false });
                                Toast.success($t('%HU')).show();
                            },
                        };
                    },
                    present: 'popup' as const,
                },
            ]
        : []),
]);

const $navigate = useNavigate();
const context = useContext();
const owner = useRequestOwner();

const salesDisabled = useSalesDisabled();
const membersPackage = useMembersPackage();

const isShowPremises = computed(() => {
    if (platform.value.config.premiseTypes.length > 0) {
        return true;
    }
    const premises = $organizationManager.value.organization.privateMeta?.premises;
    return premises && premises.length > 0;
});

// Fetch balance
async function loadPayableBalance() {
    const response = await context.value.authenticatedServer.request({
        method: 'GET',
        path: `/billing/${platform.value.membershipOrganizationId}/payable-balance`,
        decoder: DetailedPayableBalance as Decoder<DetailedPayableBalance>,
        shouldRetry: false,
        owner,
        timeout: 10_000,
    });

    return response.data;
}
</script>
