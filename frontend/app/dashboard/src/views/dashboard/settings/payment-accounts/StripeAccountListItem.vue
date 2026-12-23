<template>
    <PaymentAccountListItem
        :logo="logo"
        provider="Stripe"
        :status="account.status ?? { type: 'success', text: $t('Actief') }"
        :title="account.name || $t('%e')"
        :suffix="account.accountId"
        :description="description"
        @menu="showMenu"
    >
        <STDefinitionList size="small">
            <STDefinitionListItem v-if="account.meta.business_profile.name && account.meta.business_profile.name !== account.name" :label="$t('%Ne')">
                {{ account.meta.business_profile.name }}
            </STDefinitionListItem>
            <STDefinitionListItem v-if="account.meta.bank_account_last4" :label="$t('%zN')">
                •••• {{ account.meta.bank_account_last4 }} {{ account.meta.bank_account_bank_name && `(${account.meta.bank_account_bank_name})` }}
            </STDefinitionListItem>
            <STDefinitionListItem v-for="(payout, index) of payouts" :key="payout.label" :label="payout.label">
                {{ payout.text }}
                <STButton v-if="index === 0 && !isPhoneWidth && !isTouch" variant="icon" size="tiny" icon="info-circle" :label="$t('Meer info over uitbetalingen')" :href="$domains.getDocs(payoutDocs)" target="_blank" />
            </STDefinitionListItem>
        </STDefinitionList>

        <template v-if="!isDashboardInMenu || account.canCompleteData || issueGroups.length || refusedPaymentMethods.length" #footer>
            <template v-for="(group, index) of issueGroups" :key="group.isLater ? 'later' : 'current'">
                <STCard size="small" :title="group.title" title-position="above">
                    <STList>
                        <PaymentAccountIssueListItem v-for="issue of group.issues" :key="issue.title + issue.description" :title="issue.title" :description="issue.description" :visual="{ icon: issue.icon }" :type="issue.type" />
                    </STList>
                </STCard>
                <STButtonBar v-if="index === 0 && (account.canCompleteData || !group.isLater)" size="small">
                    <STButton v-if="account.canCompleteData" :variant="getCompleteVariant(group)" size="small" icon="external" :disabled="disabled" @click="emit('complete')">
                        {{ group.isLater || account.getBlockedText() ? $t('%Nk') : $t('Problemen oplossen') }}
                    </STButton>
                    <STButton v-if="!group.isLater" variant="outline" size="small" icon="book" :href="$domains.getDocs('documenten-stripe-afgekeurd')" target="_blank">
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

            <STButtonBar v-if="isDashboardVisible || isRefusedMethodDocsVisible || account.needsContactWithStripe" size="small">
                <STButton v-if="isDashboardVisible" variant="outline" size="small" icon="external" :disabled="disabled" @click="emit('dashboard')">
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
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import type { StripeAccount } from '@stamhoofd/structures';
import { PaymentMethodHelper } from '@stamhoofd/structures';
import type { StripeBalanceResponse } from '@stamhoofd/structures/endpoints/StripeBalanceResponse.js';
import type { StripeAccountIssue } from '@stamhoofd/structures/StripeAccount.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { useCoarsePointer } from '@stamhoofd/ui/hooks/useCoarsePointer';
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
    edit: [];
    rename: [];
    paymentMethods: [];
    duplicate: [];
    delete: [];
}>();

const payoutDocs = 'hoe-ontvang-ik-het-geld-op-mijn-rekening';

const isPhoneWidth = useIsPhoneWidth();
const isTouch = useCoarsePointer();

// The dashboard moves to the menu when there is less room on a phone, or when the button to complete data is more important.
// The dashboard of a rejected account stays visible, because it is the only next step.
const isDashboardInMenu = computed(() => props.account.meta.details_submitted && (props.account.canCompleteData || (isPhoneWidth.value && !props.account.isRejected)));

const refusedPaymentMethods = computed(() => {
    if (!props.account.meta.details_submitted || props.account.isRejected) {
        return [];
    }
    return props.account.unavailablePaymentMethods.filter(s => s.reason);
});

type IssueGroup = {
    title: string;
    issues: StripeAccountIssue[];
    isLater: boolean;
    /** Only for data that is needed later. */
    deadline?: Date;
};

/**
 * Data that is only needed later is listed separately from the current problems.
 */
const issueGroups = computed(() => {
    const groups: IssueGroup[] = [];
    const account = props.account;
    if (!account.meta.details_submitted || account.isRejected) {
        return groups;
    }

    const current = account.issues.filter(i => i.type !== 'later');
    const later = account.issues.filter(i => i.type === 'later');
    if (current.length) {
        groups.push({ title: getCurrentIssuesTitle(), issues: current, isLater: false });
    }
    if (later.length) {
        const deadline = account.laterDeadline ?? (current.length ? undefined : account.warning?.deadline);
        groups.push({
            title: deadline ? $t('Breng in orde voor {date}', { date: Formatter.date(deadline) }) : $t('Later aan te vullen'),
            issues: later,
            isLater: true,
            deadline,
        });
    }
    return groups;
});

const isDashboardVisible = computed(() => !props.account.canCompleteData && !isDashboardInMenu.value);

// The current problems already link to the same documentation
const isRefusedMethodDocsVisible = computed(() => refusedPaymentMethods.value.length > 0 && !issueGroups.value.some(g => !g.isLater));

function getCompleteVariant(group: IssueGroup) {
    if (group.isLater && !group.deadline) {
        return 'outline';
    }
    return props.account.status?.type === 'error' && !props.account.getBlockedText() ? 'destructive' : 'primary';
}

function getCurrentIssuesTitle() {
    const account = props.account;
    // Completing the data doesn't help when Stripe blocked the account for another reason
    if (!account.getBlockedText()) {
        if (!account.meta.charges_enabled) {
            return $t('Breng in orde om online betalingen te ontvangen');
        }
        if (!account.meta.payouts_enabled) {
            return $t('Breng in orde om uitbetalingen te ontvangen');
        }
    }
    if (account.warning?.deadline) {
        return $t('Breng in orde voor {date}', { date: Formatter.date(account.warning.deadline) });
    }
    return $t('Breng in orde');
}

const description = computed(() => {
    const { warning, unavailablePaymentMethods, meta } = props.account;
    if (!meta.details_submitted && !props.account.getBlockedText()) {
        return meta.charges_enabled
            ? $t('Je aansluiting is nog niet klaar.')
            : $t('Je aansluiting is nog niet klaar. Je kan nog geen online betalingen ontvangen.');
    }
    if (warning?.deadline && issueGroups.value.length && meta.charges_enabled && meta.payouts_enabled) {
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
 * The next payout and the money that has to wait longer.
 */
const payouts = computed(() => {
    const list: { label: string; text: string }[] = [];
    const { account, balance } = props;
    if (balance === undefined) {
        return list;
    }
    if (balance === null) {
        return [{ label: $t('In wacht'), text: $t('Het bedrag kon niet geladen worden') }];
    }

    let waiting = balance.waitingAmount;
    const isPaused = !account.meta.payouts_enabled;
    // A payout that is already on its way to the bank still arrives while new payouts are paused
    if (balance.nextPayoutAmount !== null && balance.nextPayoutDate && !(isPaused && balance.isNextPayoutEstimated)) {
        const replacements = { price: Formatter.price(balance.nextPayoutAmount), date: Formatter.date(balance.nextPayoutDate) };
        list.push({
            label: $t('%MA'),
            text: balance.isNextPayoutEstimated ? $t('{price} wordt uitbetaald rond {date}', replacements) : $t('{price} wordt uitbetaald op {date}', replacements),
        });
        waiting -= balance.nextPayoutAmount;
    }

    if (waiting > 0) {
        const price = Formatter.price(waiting);
        let text = list.length ? $t('{price} in wacht voor latere uitbetalingen', { price }) : $t('{price} in wacht voor uitbetaling', { price });
        if (isPaused) {
            text = account.hasUrgentIssues && !account.getBlockedText()
                ? $t('{price} in wacht, wordt uitbetaald als de problemen opgelost zijn', { price })
                : $t('{price} in wacht, uitbetalingen zijn gepauzeerd', { price });
        }
        list.push({ label: $t('In wacht'), text });
    } else if (waiting < 0) {
        // Refunds exceed the balance
        list.push({ label: $t('In wacht'), text: $t('{price} tekort, bijvoorbeeld door terugbetalingen', { price: Formatter.price(-waiting) }) });
    } else if (!list.length) {
        list.push({ label: $t('In wacht'), text: $t('Geen geld in wacht voor uitbetaling') });
    }
    return list;
});

function showMenu(event: MouseEvent) {
    const menu = new ContextMenu([
        [
            ...(isDashboardInMenu.value
                ? [new ContextMenuItem({
                        name: $t('%1M'),
                        icon: 'external',
                        action: () => {
                            emit('dashboard');
                        },
                    })]
                : []),
            ...(props.account.meta.details_submitted
                ? [new ContextMenuItem({
                        name: $t('Bewerken'),
                        icon: 'edit',
                        action: () => {
                            emit('edit');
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
