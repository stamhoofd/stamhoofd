import { reportCaughtException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PayableBalanceCollection } from '@stamhoofd/structures';
import { Formatter, Sorter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onActivated, onMounted, ref, unref } from 'vue';
import { useContextOptions } from '#context/hooks/useContextOptions.ts';
import PlatformThumbnail from '../../thumbnails/PlatformThumbnail.vue';
import { ErrorBox } from '../../errors/ErrorBox';
import { useErrors } from '../../errors/useErrors';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { useAuth } from '#hooks/useAuth.ts';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useUser } from '#hooks/useUser.ts';
import type { QuickAction, QuickActions } from '../classes/QuickActions';
import { mergeErrorBox } from '../classes/QuickActions';
import { useRegistrationQuickActions } from './useRegistrationQuickActions';

import outstandingAmountSvg from '@stamhoofd/assets/images/illustrations/outstanding-amount.svg';
import tentSvg from '@stamhoofd/assets/images/illustrations/tent.svg';
import { useVisibilityChange } from '../../hooks/useVisibilityChange.js';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

export function useDashboardQuickActions(): QuickActions {
    const registrationQuickActions = useRegistrationQuickActions();
    const contextOptions = useContextOptions();
    const context = useContext();
    const owner = useRequestOwner();
    const errors = useErrors();
    const auth = useAuth();
    const user = useUser();
    const organization = useOrganization();

    const platform = usePlatform();

    // Load outstanding amount
    const outstandingBalance = ref(null) as Ref<PayableBalanceCollection | null>;
    let lastLoadedBalance = new Date(0);

    // Fetch balance
    async function updateBalance() {
        if (!auth.hasAccessRight(AccessRight.OrganizationFinanceDirector)) {
            outstandingBalance.value = PayableBalanceCollection.create({});
            return;
        }

        if (lastLoadedBalance.getTime() > new Date().getTime() - 5 * 60 * 1000) {
            return;
        }
        lastLoadedBalance = new Date();

        try {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/organization/payable-balance',
                decoder: PayableBalanceCollection as Decoder<PayableBalanceCollection>,
                shouldRetry: true,
                owner,
                timeout: 5 * 60 * 1000,
            });

            outstandingBalance.value = response.data;
        } catch (e) {
            errors.errorBox = new ErrorBox(e);
        }
    }

    onMounted(() => {
        updateBalance().catch(reportCaughtException('browser.components.use_dashboard_quick_actions'));
    });

    onActivated(() => {
        updateBalance().catch(reportCaughtException('browser.components.use_dashboard_quick_actions'));
    });

    useVisibilityChange(() => {
        updateBalance().catch(reportCaughtException('browser.components.use_dashboard_quick_actions'));
    });

    return {
        actions: computed(() => {
            const arr: QuickAction[] = [];
            const registrationActions = unref(registrationQuickActions.actions);
            if (registrationActions.length > 0) {
                arr.push({
                    leftComponent: PlatformThumbnail,
                    title: $t('%6U'),
                    description: registrationActions.length === 1
                        ? $t('%6V')
                        : $t('%6X', { count: registrationActions.length.toString() }),
                    action: async () => {
                        contextOptions.selectOption(contextOptions.getRegistrationOption(STAMHOOFD.userMode === 'platform' ? null : organization.value, user.value));
                    },
                });
            }

            for (const organizationStatus of outstandingBalance.value?.organizations || []) {
                const open = organizationStatus.amountOpen;
                if (open <= 0) {
                    continue;
                }

                arr.push({
                    illustration: outstandingAmountSvg,
                    title: $t('%hu') + ' ' + organizationStatus.organization.name,
                    description: $t('%14H', {
                        price: Formatter.price(open),
                        name: organizationStatus.organization.name,
                    }),
                    action: async () => {
                        await GlobalEventBus.sendEvent('selectTabById', 'finances');
                    },
                });
            }

            for (const notificationType of platform.value.config.eventNotificationTypes) {
                if (!auth.permissions?.hasAccessRightForSomeResource(AccessRight.EventWrite)) {
                    continue;
                }
                const deadline = notificationType.deadlines.filter(d => d.deadline > new Date() && (d.reminderFrom === null || d.reminderFrom <= new Date())).sort((a, b) => Sorter.byDateValue(b.deadline, a.deadline))[0];
                if (deadline) {
                    arr.push({
                        illustration: tentSvg,
                        title: deadline.reminderTitle || notificationType.title,
                        description: deadline.reminderText ?? '',
                        action: async () => {
                            await GlobalEventBus.sendEvent('selectTabById', 'events');
                            if (deadline.reminderText) {
                                new Toast(deadline.reminderText, 'info').setHide(20_000).show();
                            }
                        },
                    });
                }
            }

            return arr;
        }),
        loading: computed(() => {
            return unref(registrationQuickActions.loading) || (outstandingBalance.value === null);
        }),
        errorBox: computed(() => {
            return mergeErrorBox(
                unref(registrationQuickActions.errorBox),
                errors.errorBox,
            );
        }),
    };
}
