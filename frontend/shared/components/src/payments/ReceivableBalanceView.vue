<template>
    <LoadingViewTransition>
        <div v-if="!loadingPayingOrganization" class="st-view">
            <ViewNavigationBar :title="title" :actions="actions">
                <template #right>
                    <a v-tooltip="$t('%Zpw')" :href="LocalizedDomains.getDocs('boekhoudingsmodule')" class="icon button help" target="_blank" />

                    <button v-if="showBackForward" v-tooltip="$t('%hg')" type="button" class="button icon arrow-up" :disabled="!hasPrevious" @click="goBack" />
                    <button v-if="showBackForward" v-tooltip="$t('%hh')" type="button" class="button icon arrow-down" :disabled="!hasNext" @click="goForward" />
                </template>
            </ViewNavigationBar>

            <main>
                <p :class="'style-title-prefix'">
                    {{ title }}
                </p>

                <h1 class="style-navigation-title" @click="onClick">
                    {{ payingOrganization?.name ?? item.object.name }} <span v-if="canClick" class="icon arrow-right-small gray" />
                </h1>

                <p v-if="item.objectType === ReceivableBalanceType.userWithoutMembers" class="info-box">
                    {{ $t("%1HP") }}
                </p>

                <STDefinitionList :aria-label="$t('%YI')">
                    <STDefinitionListItem v-if="showReminder" icon="clock" :label="$t('%Zq9')" :value="reminder.sentAt" :placeholder="$t('%hm')" :description="reminder.description" />
                    <STDefinitionListItem v-if="emails.length" icon="email" :label="$t('%1FK')">
                        <EmailAddresses :emails="emails" />
                    </STDefinitionListItem>
                    <STDefinitionListItem icon="location" :label="$t('%Cn')" :value="payingOrganization?.address?.toString()" copyable />
                    <STDefinitionListItem icon="earth" :label="$t('%5')" :value="payingOrganization?.uri ?? item.object.uri" copyable />
                </STDefinitionList>
                <STSeparator v-if="showReminder || emails.length || payingOrganization?.address || item.object.uri" />

                <ReceivableBalanceBox :item="item" :member="member" :hide-segmented-control="item.objectType !== ReceivableBalanceType.organization" :paying-organization="payingOrganization" />
            </main>
        </div>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';

import LoadingViewTransition from '#containers/LoadingViewTransition.vue';
import PromiseView from '#containers/PromiseView.vue';
import ViewNavigationBar from '#navigation/ViewNavigationBar.vue';
import type { SecondaryViewAction } from '#navigation/viewActions.ts';
import EmailAddresses from '#email/EmailAddresses.vue';
import { useMembersObjectFetcher } from '#fetchers/useMembersObjectFetcher.ts';
import { useExternalOrganization } from '#groups/hooks/useExternalOrganization.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useBackForward } from '#hooks/useBackForward.ts';
import { getOrganizationDashboardUrl } from '#organizations/getOrganizationDashboardUrl.ts';
import { useShowOrganizationAsPlatformAdmin } from '#organizations/useShowOrganizationAsPlatformAdmin.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PlatformMember, ReceivableBalance } from '@stamhoofd/structures';
import { LimitedFilteredRequest, ReceivableBalanceType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { computed } from 'vue';
import ReceivableBalanceBox from './ReceivableBalanceBox.vue';
import { useOrganization } from '#hooks/useOrganization.ts';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';

const props = withDefaults(
    defineProps<{
        item: ReceivableBalance;
        getNext: (current: ReceivableBalance) => ReceivableBalance | null;
        getPrevious: (current: ReceivableBalance) => ReceivableBalance | null;
        member?: PlatformMember | null;
    }>(),
    {
        member: null,
    });

const { goBack, goForward, hasNext, hasPrevious, showBackForward } = useBackForward('item', props);
const present = usePresent();
const memberFetcher = useMembersObjectFetcher();
const payingOrganizationId = computed(() => {
    return props.item.objectType === ReceivableBalanceType.organization ? props.item.object.id : null;
});
const { externalOrganization: payingOrganization, loading: loadingPayingOrganization } = useExternalOrganization(payingOrganizationId);
const organization = useOrganization();
const auth = useAuth();
const { canShowOrganization, showOrganization } = useShowOrganizationAsPlatformAdmin();

const title = computed(() => {
    return $t('%76');
});

const showReminder = computed(() => !!organization.value?.privateMeta?.balanceNotificationSettings?.enabled && props.item.amountOpen > 0 && [ReceivableBalanceType.organization, ReceivableBalanceType.user].includes(props.item.objectType));

/** The email address of a user. The contacts of other balances are listed below. */
const emails = computed(() => {
    const { contacts } = props.item.object;
    const isUser = [ReceivableBalanceType.userWithoutMembers, ReceivableBalanceType.user].includes(props.item.objectType);
    return isUser && contacts.length === 1 && contacts[0].emails.length === 1 ? contacts[0].emails : [];
});

const reminder = computed(() => {
    const { lastReminderEmail, reminderEmailCount, lastReminderAmountOpen, amountOpen } = props.item;
    if (!lastReminderEmail || reminderEmailCount === 0) {
        return { sentAt: null, description: $t('%Zpz') };
    }

    const lines: string[] = [];
    if (reminderEmailCount > 1) {
        lines.push($t('%hn', { count: reminderEmailCount.toString() }));
    }
    if (lastReminderAmountOpen !== amountOpen) {
        lines.push($t('%ho', { amount: Formatter.price(lastReminderAmountOpen) }));
    }
    return { sentAt: Formatter.dateTime(lastReminderEmail, true), description: lines.join('\n') };
});

const canOpenPayingOrganization = computed(() => !!payingOrganization.value && canShowOrganization(payingOrganization.value));

const canClick = computed(() => {
    return props.item.objectType === ReceivableBalanceType.member || canOpenPayingOrganization.value;
});

const actions = computed<SecondaryViewAction[]>(() => [
    {
        name: $t('%zv'),
        icon: 'external',
        enabled: !!payingOrganization.value && auth.getPermissionsForOrganization(payingOrganization.value)?.isEmpty === false,
        action: openPayingOrganizationDashboard,
    },
]);

function openPayingOrganizationDashboard() {
    window.open(getOrganizationDashboardUrl(payingOrganization.value!), '_blank');
}

async function onClick() {
    if (props.item.objectType === ReceivableBalanceType.member) {
        await showMember(props.item.object.id);
    } else if (payingOrganization.value && canOpenPayingOrganization.value) {
        await showOrganization(payingOrganization.value);
    }
}

const helpText = props.item.objectType === ReceivableBalanceType.member || props.item.objectType === ReceivableBalanceType.user || props.item.objectType === ReceivableBalanceType.userWithoutMembers ? $t('%hf') : null;

async function showMember(memberId: string) {
    const component = new ComponentWithProperties(NavigationController, {
        root: new ComponentWithProperties(PromiseView, {
            promise: async () => {
                const members = await memberFetcher.fetch(new LimitedFilteredRequest({
                    filter: {
                        id: memberId,
                    },
                    limit: 1,
                }));
                if (members.results.length === 0) {
                    Toast.error($t('%yX')).show();
                    throw new Error('Member not found');
                }
                return AsyncComponent(() => import('#members/MemberSegmentedView.vue'), {
                    member: members.results[0],
                });
            },
        }),
    });

    await present({
        components: [component],
        modalDisplayStyle: 'popup',
    });
}

</script>
