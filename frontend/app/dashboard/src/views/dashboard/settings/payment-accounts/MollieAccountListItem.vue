<template>
    <PaymentAccountListItem
        :logo="logo"
        provider="Mollie"
        :status="{ type: status.type, text: status.text ?? (status.type === 'success' ? $t('Actief') : $t('Actie nodig')) }"
        :title="account?.name || $t('%1Ox')"
        :suffix="account?.id"
        :description="status.text"
        @menu="showMenu"
    >
        <STDefinitionList v-if="account?.iban || waitingText || profiles.length > 1" size="small">
            <STDefinitionListItem v-if="account?.iban" :label="$t('%zN')">
                {{ account.iban }}
            </STDefinitionListItem>
            <STDefinitionListItem v-if="waitingText" :label="$t('In wacht')">
                {{ waitingText }}
            </STDefinitionListItem>
            <STDefinitionListItem v-if="profiles.length > 1" :label="$t('Profiel')">
                <STErrorsInput error-fields="mollieProfile" :error-box="errorBox">
                    <STDropdown v-model="selectedProfile" size="small" :label="$t('Profiel')" :placeholder="$t('Kies een profiel')" :options="profileOptions" />
                </STErrorsInput>
            </STDefinitionListItem>
        </STDefinitionList>

        <template v-if="!isPhoneWidth || status.text || onboarding.missingScopes.length" #footer>
            <STMessageBox v-if="onboarding.missingScopes.length" variant="warning" size="small">
                {{ $t('%Zqd') }}
                <template #button>
                    <STButton variant="outline" size="small" icon="sync" @click="emit('reconnect')">
                        {{ $t('%ZqJ') }}
                    </STButton>
                </template>
            </STMessageBox>
            <STButtonBar v-if="!isPhoneWidth || status.text" size="small">
                <STButton v-if="!isPhoneWidth || status.needsData" :variant="status.needsData ? (status.type === 'error' ? 'destructive' : 'primary') : 'outline'" size="small" icon="external" :loading="loading" @click="emit('dashboard')">
                    {{ status.needsData ? $t('%Nk') : $t('Mollie Dashboard') }}
                </STButton>
                <STButton v-if="status.text" variant="outline" size="small" icon="book" :href="$domains.getDocs('mollie')" target="_blank">
                    {{ $t('%19t') }}
                </STButton>
            </STButtonBar>
        </template>
    </PaymentAccountListItem>
</template>

<script lang="ts" setup>
import logo from '@stamhoofd/assets/images/partners/icons/mollie-square.png';
import type { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import STErrorsInput from '@stamhoofd/components/errors/STErrorsInput.vue';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import type { MollieOnboarding, MollieProfile } from '@stamhoofd/structures';
import type { MollieAccount } from '@stamhoofd/structures/MollieAccount.js';
import { MollieProfileStatus, MollieStatus } from '@stamhoofd/structures/OrganizationPrivateMetaData.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import PaymentAccountListItem from './PaymentAccountListItem.vue';
import type { PaymentAccountStatus } from './PaymentAccountStatus';
import { useIsPhoneWidth } from './useIsPhoneWidth';

const props = defineProps<{
    onboarding: MollieOnboarding;
    /** Null while it isn't loaded, or when Mollie didn't return it. */
    account: MollieAccount | null;
    profiles: MollieProfile[];
    errorBox: ErrorBox | null;
    /** The dashboard is being opened. */
    loading: boolean;
}>();

/** The id of the profile that receives the payments. */
const selectedProfile = defineModel<string | null>('selectedProfile', { required: true });

const emit = defineEmits<{
    dashboard: [];
    reconnect: [];
    disconnect: [];
}>();

const isPhoneWidth = useIsPhoneWidth();

const waitingText = computed(() => {
    const amount = props.account?.waitingAmount ?? null;
    if (amount === null) {
        return null;
    }
    if (amount < 0) {
        // Refunds exceed the balance
        return $t('{price} tekort, bijvoorbeeld door terugbetalingen', { price: Formatter.price(-amount) });
    }
    return amount === 0 ? $t('Geen geld in wacht voor uitbetaling') : $t('{price} in wacht voor uitbetaling', { price: Formatter.price(amount) });
});

const profileStatuses: Record<MollieProfileStatus, { icon: string; iconVariant?: IconVariant; text: string }> = {
    [MollieProfileStatus.Verified]: { icon: 'success', iconVariant: 'success', text: $t('%O1') },
    [MollieProfileStatus.Unverified]: { icon: 'clock', text: $t('%O2') },
    [MollieProfileStatus.Blocked]: { icon: 'canceled', iconVariant: 'error', text: $t('%O3') },
};

const profileOptions = computed<DropdownOption<string>[]>(() => props.profiles.map((profile) => {
    const { text, ...icon } = profileStatuses[profile.status];
    return {
        value: profile.id,
        label: profile.name,
        description: [profile.website.replace(/^https?:\/\//, ''), text].filter(Boolean).join(' · '),
        ...icon,
    };
}));

const status = computed<{ type: PaymentAccountStatus['type']; text?: string; needsData?: boolean }>(() => {
    const onboarding = props.onboarding;
    const isInReview = onboarding.status === MollieStatus.InReview;
    if (!onboarding.canReceivePayments) {
        return isInReview
            ? { type: 'pending', text: $t('Je kan nog geen online betalingen ontvangen via Mollie. Mollie kijkt je gegevens nog na.') }
            : { type: 'error', text: $t('%Nw'), needsData: true };
    }

    // Payments fail with a profile that is not verified, also when the account itself is fine.
    // A single profile is used without selecting it. Without a choice between more profiles, we use one of them.
    const hasMultiple = props.profiles.length > 1;
    const selected = hasMultiple ? props.profiles.find(p => p.id === selectedProfile.value) : undefined;
    const usedProfiles = selected ? [selected] : props.profiles;
    const usedStatuses = new Set(usedProfiles.map(p => p.status));
    if (usedStatuses.size === 1 && usedStatuses.has(MollieProfileStatus.Blocked)) {
        if (selected) {
            return { type: 'error', text: $t('Mollie heeft dit profiel geblokkeerd, dus je kan geen betalingen ontvangen. Kies een ander profiel.') };
        }
        return {
            type: 'error',
            text: hasMultiple
                ? $t('Mollie heeft al je profielen geblokkeerd, dus je kan geen betalingen ontvangen. Neem contact op met Mollie.')
                : $t('Mollie heeft je profiel geblokkeerd, dus je kan geen betalingen ontvangen. Neem contact op met Mollie.'),
        };
    }

    if (usedStatuses.has(MollieProfileStatus.Unverified) && !usedStatuses.has(MollieProfileStatus.Verified)) {
        if (!isInReview && (!onboarding.canReceiveSettlements || onboarding.status === MollieStatus.NeedsData)) {
            // Waiting for the review of the profile doesn't help
            return { type: 'error', text: $t('%Nw'), needsData: true };
        }
        if (selected) {
            return { type: 'pending', text: $t('Mollie kijkt dit profiel nog na. Tot dan kan je er geen betalingen mee ontvangen.') };
        }
        return {
            type: 'pending',
            text: hasMultiple
                ? $t('Mollie kijkt je profielen nog na. Tot dan kan je geen betalingen ontvangen.')
                : $t('Mollie kijkt je profiel nog na. Tot dan kan je geen betalingen ontvangen.'),
        };
    }
    if (!onboarding.canReceiveSettlements && !isInReview) {
        return { type: 'error', text: $t('%Nx'), needsData: true };
    }
    if (usedStatuses.size > 1 && usedStatuses.has(MollieProfileStatus.Verified)) {
        return { type: 'warning', text: $t('Kies een geverifieerd profiel, anders kunnen betalingen mislukken.') };
    }
    if (isInReview) {
        return {
            type: 'pending',
            text: onboarding.canReceiveSettlements ? $t('%Nz') : $t('Je kan nog geen uitbetalingen ontvangen van Mollie. Mollie kijkt je gegevens nog na.'),
        };
    }
    if (onboarding.status === MollieStatus.NeedsData) {
        return { type: 'warning', text: $t('%Ny'), needsData: true };
    }
    return { type: onboarding.missingScopes.length ? 'warning' : 'success' };
});

function showMenu(event: MouseEvent) {
    const menu = new ContextMenu([
        [
            ...(isPhoneWidth.value && !status.value.needsData
                ? [new ContextMenuItem({
                        name: $t('Mollie Dashboard'),
                        icon: 'external',
                        action: () => {
                            emit('dashboard');
                        },
                    })]
                : []),
            new ContextMenuItem({
                name: $t('%1Om'),
                icon: 'book',
                action: () => {
                    window.open(LocalizedDomains.getDocs('mollie'), '_blank');
                },
            }),
        ],
        [
            new ContextMenuItem({
                name: $t('Loskoppelen'),
                icon: 'trash',
                destructive: true,
                action: () => {
                    emit('disconnect');
                },
            }),
        ],
    ]);
    menu.show({ clickEvent: event }).catch(reportCaughtException('browser.navigation.context_menu'));
}
</script>
