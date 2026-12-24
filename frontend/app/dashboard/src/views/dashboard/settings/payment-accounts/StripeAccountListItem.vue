<template>
    <PaymentAccountListItem
        :logo="logo"
        provider="Stripe"
        :status="account.status ?? { type: 'success', text: $t('Actief') }"
        :title="account.name || $t('%e')"
        :account-id="account.accountId"
        :tag="isOwnAccount ? { label: $t('Eigen beheer'), icon: 'key' } : undefined"
        :description="description"
        @menu="showMenu"
    >
        <STDefinitionList size="small">
            <STDefinitionListItem v-if="isOwnAccount" :label="$t('Account')">
                <Copyable>{{ account.accountId }}</Copyable>
            </STDefinitionListItem>
            <STDefinitionListItem v-if="isOwnAccount" :label="$t('Tarieven')">
                {{ $t('Officiële tarieven van Stripe') }}
            </STDefinitionListItem>
            <STDefinitionListItem v-if="account.meta.business_profile.name && account.meta.business_profile.name !== account.name" :label="$t('%Ne')">
                {{ account.meta.business_profile.name }}
            </STDefinitionListItem>
            <STDefinitionListItem v-if="account.meta.bank_account_last4" :label="$t('%zN')">
                •••• {{ account.meta.bank_account_last4 }} {{ account.meta.bank_account_bank_name && `(${account.meta.bank_account_bank_name})` }}
            </STDefinitionListItem>
            <STDefinitionListItem v-for="(payout, index) of payouts" :key="payout.label" :label="payout.label">
                <STSkeleton v-if="payout.text === null" class="payout-skeleton" />
                <template v-else>
                    {{ payout.text + ' ' }}
                </template>
                <STButton v-if="index === 0 && !isPhoneWidth && !isTouch" variant="icon" size="tiny" icon="info-circle" :label="$t('Meer info over uitbetalingen')" :href="$domains.getDocs(payoutDocs)" target="_blank" />
            </STDefinitionListItem>
        </STDefinitionList>

        <template v-if="account.isRejected || account.canCompleteData || issueGroups.length || refusedPaymentMethods.length" #footer>
            <template v-for="group of issueGroups" :key="group.type">
                <STCard size="small" :title="group.title" title-position="above">
                    <STList>
                        <PaymentAccountIssueListItem v-for="issue of group.issues" :key="issue.title + issue.description" :title="issue.title" :description="issue.description" :visual="{ icon: issue.icon }" :type="issue.type" />
                    </STList>
                </STCard>
                <STButtonBar v-if="group === buttonsGroup && (account.canCompleteData || hasRefusedData)" size="small">
                    <STButton v-if="account.canCompleteData" :variant="getCompleteVariant(group)" size="small" icon="external" :disabled="disabled" @click="emit('complete')">
                        {{ getCompleteText() }}
                    </STButton>
                    <STButton v-if="hasRefusedData" variant="outline" size="small" icon="book" :href="$domains.getDocs('documenten-stripe-afgekeurd')" target="_blank">
                        {{ $t('%19t') }}
                    </STButton>
                </STButtonBar>
            </template>
            <STButtonBar v-if="!issueGroups.length && account.canCompleteData" size="small">
                <STButton variant="primary" size="small" icon="external" :disabled="disabled" @click="emit('complete')">
                    {{ $t('%Nk') }}
                </STButton>
            </STButtonBar>

            <STCard v-if="refusedPaymentMethods.length" size="small" :title="$t('Niet beschikbare betaalmethodes')" title-position="above">
                <STList>
                    <PaymentAccountIssueListItem v-for="{ method, reason } of refusedPaymentMethods" :key="method" :title="PaymentMethodHelper.getNameCapitalized(method)" :description="reason" :visual="getPaymentMethodVisual(method)" type="refused" />
                </STList>
            </STCard>

            <STButtonBar v-if="account.isRejected || isRefusedMethodDocsVisible || account.needsContactWithStripe" size="small">
                <STButton v-if="account.isRejected" variant="outline" size="small" icon="external" :disabled="disabled" @click="emit('dashboard')">
                    {{ $t('%1M') }}
                </STButton>
                <STButton v-if="isRefusedMethodDocsVisible" variant="outline" size="small" icon="book" :href="$domains.getDocs('documenten-stripe-afgekeurd')" target="_blank">
                    {{ $t('%19t') }}
                </STButton>
                <STButton v-if="account.needsContactWithStripe" variant="outline" size="small" icon="email" :href="$domains.getDocs('contacteer-stripe')" target="_blank">
                    {{ $t('Contacteer Stripe') }}
                </STButton>
            </STButtonBar>
        </template>
    </PaymentAccountListItem>
</template>

<script lang="ts" setup>
import logo from '@stamhoofd/assets/images/partners/icons/stripe-square.svg';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu';
import { getPaymentMethodVisual } from '@stamhoofd/components/payments/paymentIcons';
import Copyable from '@stamhoofd/components/typography/Copyable.vue';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import type { StripeAccount } from '@stamhoofd/structures';
import { PaymentMethodHelper } from '@stamhoofd/structures';
import type { StripeBalanceResponse } from '@stamhoofd/structures/endpoints/StripeBalanceResponse.js';
import type { StripeAccountIssue } from '@stamhoofd/structures/StripeAccount.js';
import { isOwnStripeAccount } from '@stamhoofd/components/stripe/isOwnStripeAccount.ts';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { useCoarsePointer } from '@stamhoofd/ui/hooks/useCoarsePointer';
import STSkeleton from '@stamhoofd/ui/feedback/STSkeleton.vue';
import STButtonBar from '@stamhoofd/ui/layout/STButtonBar.vue';
import STCard from '@stamhoofd/ui/layout/STCard.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import PaymentAccountIssueListItem from './PaymentAccountIssueListItem.vue';
import PaymentAccountListItem from './PaymentAccountListItem.vue';
import { useIsPhoneWidth } from './useIsPhoneWidth';

const props = defineProps<{
    account: StripeAccount;
    /** Undefined while it isn't loaded, null when that failed. */
    balance?: StripeBalanceResponse | null;
    /** Blocks the buttons that open Stripe. */
    disabled?: boolean;
    /** Only possible when all accounts are completed. */
    canAddAccount: boolean;
}>();

const emit = defineEmits<{
    /** Open the form of Stripe to complete or correct data. */
    complete: [];
    dashboard: [];
    rename: [];
    paymentMethods: [];
    duplicate: [];
    delete: [];
}>();

const payoutDocs = 'hoe-ontvang-ik-het-geld-op-mijn-rekening';

const isPhoneWidth = useIsPhoneWidth();
const isTouch = useCoarsePointer();
const isOwnAccount = computed(() => isOwnStripeAccount(props.account));

const refusedPaymentMethods = computed(() => {
    if (!props.account.meta.details_submitted || props.account.isRejected) {
        return [];
    }
    return props.account.unavailablePaymentMethods.filter(s => s.reason);
});

type IssueGroup = {
    title: string;
    issues: StripeAccountIssue[];
    type: StripeAccountIssue['type'];
    /** Only for data that is needed later. */
    deadline?: Date;
};

/**
 * Separates what Stripe refused from what is missing, and from what is only needed later.
 */
const issueGroups = computed(() => {
    const groups: IssueGroup[] = [];
    const account = props.account;
    if (!account.meta.details_submitted || account.isRejected) {
        return groups;
    }

    const refused = account.issues.filter(i => i.type === 'refused');
    const missing = account.issues.filter(i => i.type === 'missing');
    const later = account.issues.filter(i => i.type === 'later');
    if (refused.length) {
        groups.push({ title: $t('Niet in orde'), issues: refused, type: 'refused' });
    }
    if (missing.length) {
        groups.push({ title: $t('Ontbreekt nog'), issues: missing, type: 'missing' });
    }
    if (later.length) {
        const deadline = account.laterDeadline ?? (groups.length ? undefined : account.warning?.deadline);
        groups.push({
            title: deadline ? $t('Aan te vullen voor {date}', { date: Formatter.date(deadline) }) : $t('Later aan te vullen'),
            issues: later,
            type: 'later',
            deadline,
        });
    }
    return groups;
});

const hasRefusedData = computed(() => issueGroups.value.some(g => g.type === 'refused'));
// The refused data already links to the same documentation
const isRefusedMethodDocsVisible = computed(() => refusedPaymentMethods.value.length > 0 && !hasRefusedData.value);

// Completing data solves everything that is needed now, so the buttons follow the last of those groups
const buttonsGroup = computed(() => issueGroups.value.filter(g => g.type !== 'later').at(-1) ?? issueGroups.value[0]);

function getCompleteText() {
    if (props.account.needsOnlyIdentityCheck && !props.account.getBlockedText()) {
        return $t('Identiteitsbewijs opladen');
    }
    return hasRefusedData.value && !props.account.getBlockedText() ? $t('Problemen oplossen') : $t('%Nk');
}

function getCompleteVariant(group: IssueGroup) {
    if (group.type === 'later' && !group.deadline) {
        return 'outline';
    }
    if (props.account.needsOnlyIdentityCheck) {
        return 'primary';
    }
    return props.account.status?.type === 'error' && !props.account.getBlockedText() ? 'destructive' : 'primary';
}

const description = computed(() => {
    const { warning, unavailablePaymentMethods, meta } = props.account;
    if (!meta.details_submitted && !props.account.getBlockedText()) {
        return meta.charges_enabled
            ? $t('Je aansluiting is nog niet klaar.')
            : $t('Je aansluiting is nog niet klaar. Je kan nog geen online betalingen ontvangen.');
    }
    if (warning?.deadline && issueGroups.value.length && issueGroups.value.every(g => g.deadline) && meta.charges_enabled && meta.payouts_enabled) {
        // The title of the issues contains the date
        return $t('Stripe zet betalingen en uitbetalingen stop als je gegevens niet op tijd in orde zijn.');
    }
    if (warning?.onlyPaymentMethods && unavailablePaymentMethods.every(s => s.reason)) {
        // All of them are listed with the reason
        return undefined;
    }
    return warning?.text;
});

/**
 * The next payout and the money that has to wait longer. The text is null while it loads.
 *
 * Always the same rows, so nothing moves when the balance is loaded.
 */
const payouts = computed((): { label: string; text: string | null }[] => {
    if (!props.account.meta.details_submitted) {
        return [];
    }
    return [
        { label: $t('%MA'), text: getNextPayoutText() },
        { label: $t('In wacht'), text: getWaitingText() },
    ];
});

/**
 * Null when there is no next payout, or when it isn't known.
 */
const nextPayout = computed(() => {
    const { account, balance } = props;
    if (!balance || balance.nextPayoutAmount === null || !balance.nextPayoutDate) {
        return null;
    }
    // A payout that is already on its way to the bank still arrives while new payouts are paused
    if (!account.meta.payouts_enabled && balance.isNextPayoutEstimated) {
        return null;
    }
    return { amount: balance.nextPayoutAmount, date: balance.nextPayoutDate, isEstimated: balance.isNextPayoutEstimated };
});

function getNextPayoutText() {
    const { account, balance } = props;
    if (balance === undefined) {
        return null;
    }
    if (nextPayout.value) {
        const { amount, date, isEstimated } = nextPayout.value;
        const replacements = { price: Formatter.price(amount), date: Formatter.date(date) };
        return isEstimated ? $t('{price} wordt uitbetaald rond {date}', replacements) : $t('{price} wordt uitbetaald op {date}', replacements);
    }
    if (balance === null) {
        return $t('Niet gekend');
    }
    if (account.meta.payouts_enabled) {
        return $t('Geen uitbetaling gepland');
    }
    return account.meta.hadPayoutsEnabled ? $t('Gepauzeerd') : $t('Nog niet mogelijk');
}

function getWaitingText() {
    const { account, balance } = props;
    if (balance === undefined) {
        return null;
    }
    if (balance === null) {
        return $t('Het bedrag kon niet geladen worden');
    }

    const waiting = balance.waitingAmount - (nextPayout.value?.amount ?? 0);
    if (waiting < 0) {
        // Refunds exceed the balance
        return $t('{price} tekort, bijvoorbeeld door terugbetalingen', { price: Formatter.price(-waiting) });
    }
    if (waiting === 0) {
        return nextPayout.value ? $t('Geen ander geld in wacht') : $t('Geen geld in wacht voor uitbetaling');
    }
    const price = Formatter.price(waiting);
    if (!account.meta.payouts_enabled) {
        return account.hasUrgentIssues && !account.getBlockedText()
            ? $t('{price} in wacht, wordt uitbetaald als de problemen opgelost zijn', { price })
            : $t('{price} in wacht, uitbetalingen zijn gepauzeerd', { price });
    }
    return nextPayout.value ? $t('{price} in wacht voor latere uitbetalingen', { price }) : $t('{price} in wacht voor uitbetaling', { price });
}

function showMenu(event: MouseEvent) {
    const menu = new ContextMenu([
        [
            ...(props.account.meta.details_submitted
                ? [new ContextMenuItem({
                        name: $t('%1M'),
                        icon: 'external',
                        action: () => {
                            emit('dashboard');
                        },
                    })]
                : []),
            ...(props.account.isRejected
                ? []
                : [new ContextMenuItem({
                        name: $t('Betaalmethodes wijzigen'),
                        icon: 'card',
                        action: () => {
                            emit('paymentMethods');
                        },
                    })]),
            // The name of a standard account can only be changed in the Stripe Dashboard
            ...(props.account.meta.type === 'express'
                ? [new ContextMenuItem({
                        name: $t('Weergavenaam wijzigen'),
                        icon: 'label',
                        action: () => {
                            emit('rename');
                        },
                    })]
                : []),
            ...(props.account.meta.details_submitted && !props.account.isRejected
                ? [new ContextMenuItem({
                        name: $t('Account dupliceren'),
                        description: props.canAddAccount ? '' : $t('Vervolledig eerst je andere Stripe-account.'),
                        icon: 'copy',
                        disabled: props.disabled || !props.canAddAccount,
                        action: () => {
                            emit('duplicate');
                        },
                    })]
                : []),
            new ContextMenuItem({
                name: $t('%Nl'),
                icon: 'book',
                action: () => {
                    window.open(LocalizedDomains.getDocs('stripe'), '_blank');
                },
            }),
            ...(isPhoneWidth.value || isTouch.value
                ? [new ContextMenuItem({
                        name: $t('Meer info over uitbetalingen'),
                        icon: 'book',
                        action: () => {
                            window.open(LocalizedDomains.getDocs(payoutDocs), '_blank');
                        },
                    })]
                : []),
        ],
        [
            new ContextMenuItem({
                name: $t('%Kk'),
                icon: 'trash',
                destructive: true,
                action: () => {
                    emit('delete');
                },
            }),
        ],
    ].filter(items => items.length > 0));
    menu.show({ clickEvent: event }).catch(reportCaughtException('browser.navigation.context_menu'));
}
</script>

<style lang="scss" scoped>
.payout-skeleton {
    --st-skeleton-width: 180px;
    // Otherwise the row is higher than its text
    vertical-align: middle;
}
</style>
