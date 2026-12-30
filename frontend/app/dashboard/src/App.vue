<template>
    <ComponentWithPropertiesInstance :component="root" />
</template>

<script lang="ts" setup>
import { ComponentWithProperties, ComponentWithPropertiesInstance, ModalStackComponent, NavigationController, setTitleSuffix, SplitViewController, useCurrentComponent } from '@stamhoofd/browser-navigation';
import { useLoginRoot } from '@stamhoofd/components/auth/useLoginRoot.ts';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import AuthenticatedView from '@stamhoofd/components/containers/AuthenticatedView.vue';
import TabBarController from '@stamhoofd/components/containers/TabBarController.vue';
import { TabBarItem, TabBarItemGroup } from '@stamhoofd/components/containers/TabBarItem.ts';
import { openNolt, useOpenPendingNoltLogin } from '@stamhoofd/components/helpers/nolt.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import { manualFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { canOpenJudicialRecords, createJudicialRecordsTab } from '@stamhoofd/components/judicial-record/judicialRecordsTab.ts';
import { useWaitingJudicialRecordsBadge } from '@stamhoofd/components/judicial-record/useWaitingJudicialRecords.ts';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { getEventTypes } from '@stamhoofd/structures';
import { computed, ref } from 'vue';
import { WhatsNewCount } from './classes/WhatsNewCount';
import { buildTranslatedUrl } from '@stamhoofd/components/containers/TranslatedUrl.ts';
import { useProvideEventWebshopViews } from './providers/provideEventWebshopViews';
import { useProvideMemberViews } from '@stamhoofd/components/members/provideMemberViews';
import { useProvideEventViews } from '@stamhoofd/components/events/provideEventViews';
import { useProvideGroupViews } from '@stamhoofd/components/groups/provideGroupViews';
import { useProvidePaymentViews } from '@stamhoofd/components/payments/providePaymentViews';
import { removeExpiredStripeDraft } from './views/dashboard/settings/payment-accounts/stripeDraftStorage';
import { useProvideBreakdownViews } from './views/dashboard/breakdown/provideBreakdownViews';
import { useProvideSGVSync } from '@stamhoofd/sgv-frontend/provideSGVSync';

useProvideEventWebshopViews();
useProvideMemberViews();
useProvideEventViews();
useProvideGroupViews();
useProvidePaymentViews();
useProvideBreakdownViews();
useProvideSGVSync();
useOpenPendingNoltLogin();

removeExpiredStripeDraft().catch(reportCaughtException('browser.dashboard.app'));

const context = useContext();
const platform = usePlatform();
const getLoginRoot = useLoginRoot();

function wrapWithModalStack(component: ComponentWithProperties) {
    return new ComponentWithProperties(ModalStackComponent, { root: component });
}

const root = new ComponentWithProperties(AuthenticatedView, {
    noPermissionsRoot: wrapWithModalStack(getNoPermissionsView()),
    loginRoot: wrapWithModalStack(getLoginRoot()),
    root: wrapWithModalStack(getRoot()),
});
const component = useCurrentComponent();
if (component?.checkRoutes) {
    root.setCheckRoutes();
}

function getNoPermissionsView() {
    return new ComponentWithProperties(TabBarController, {
        tabs: [
            new TabBarItem({
                icon: 'key',
                name: $t('%GV'),
                component: new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('@stamhoofd/components/auth/NoPermissionsView.vue'), {}),
                }),
            }),
        ],
    });
}

function getRoot() {
    const organization = context.value.organization;
    if (!organization) {
        throw new Error('Organization should be provided in dashboard route');
    }
    // When switching between organizations, we allso need to load the right locale, which can happen async normally
    const startView = new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('./views/start/StartView.vue'), {}),
    });

    setTitleSuffix(context.value.organization?.name ?? '');

    const startTab = new TabBarItem({
        id: 'start',
        icon: 'home',
        name: $t('%I'),
        component: startView,
    });

    const onboardingTab = new TabBarItem({
        id: 'onboarding',
        icon: 'home',
        name: $t('%1XI'),
        url: buildTranslatedUrl({ nl: 'onboarding', fr: 'onboarding', en: 'onboarding' }),
        component: new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('./views/onboarding/OnboardingStartView.vue'), {}),
        }),
    });

    const membersTab = new TabBarItem({
        id: 'members',
        icon: 'group',
        name: $t('%1EH'),
        url: buildTranslatedUrl({ nl: 'leden', fr: 'membres', en: 'members' }),
        component: new ComponentWithProperties(NavigationController, {
            root: new ComponentWithProperties(SplitViewController, {
                root: AsyncComponent(() => import('./views/members/MembersMenuModern.vue'), {}),
            }),
        }),
    });

    const calendarTab = new TabBarItem({
        id: 'events',
        icon: 'calendar',
        name: $t('%uB'),
        url: buildTranslatedUrl({ nl: 'activiteiten', fr: 'activites', en: 'activities' }),
        component: new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('@stamhoofd/components/events/ManageEventsView.vue'), {}),
        }),
    });

    const webshopsTab = new TabBarItem({
        id: 'webshops',
        icon: 'basket',
        name: STAMHOOFD.platformName.toLowerCase() === 'ravot' ? $t('%ZZe') : $t('%1Pd'),
        component: new ComponentWithProperties(SplitViewController, {
            root: AsyncComponent(() => import('./views/webshops/WebshopsMenu.vue'), {}),
        }),
    });

    const whatsNewBadge = ref('');

    const loadWhatsNew = () => {
        const currentCount = localStorage.getItem('what-is-new');
        if (currentCount) {
            const c = parseInt(currentCount);
            if (!isNaN(c) && WhatsNewCount - c > 0) {
                whatsNewBadge.value = (WhatsNewCount - c).toString();
            }
        } else {
            localStorage.setItem('what-is-new', WhatsNewCount.toString());
        }
    };
    loadWhatsNew();

    const settingsTab = new TabBarItem({
        id: 'settings',
        icon: 'settings',
        name: $t('%xU'),
        url: buildTranslatedUrl({ nl: 'instellingen', fr: 'parametres', en: 'settings' }),
        component: new ComponentWithProperties(SplitViewController, {
            root: AsyncComponent(() => import('./views/dashboard/settings/SettingsView.vue'), {}),
        }),
    });

    const financesTab = new TabBarItem({
        id: 'finances',
        icon: 'calculator',
        name: $t('%tx'),
        component: new ComponentWithProperties(SplitViewController, {
            root: AsyncComponent(() => import('./views/dashboard/settings/FinancesView.vue'), {}),
        }),
    });

    const documentsTab = new TabBarItem({
        id: 'documents',
        icon: 'file-filled',
        name: $t('%tw'),
        component: new ComponentWithProperties(SplitViewController, {
            root: AsyncComponent(() => import('./views/dashboard/documents/DocumentTemplatesView.vue'), {}),
        }),
    });

    const auditLogsTab = new TabBarItem({
        id: 'audit-logs',
        icon: 'history',
        name: $t('%GY'),
        component: new ComponentWithProperties(SplitViewController, {
            root: AsyncComponent(() => import('@stamhoofd/components/audit-logs/AuditLogsView.vue'), {}),
        }),
    });

    const communicationTab = new TabBarItem({
        id: 'communication',
        icon: 'email-filled',
        name: $t('%1DK'),
        url: buildTranslatedUrl({ nl: 'berichten', fr: 'messages', en: 'messages' }),
        component: new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('@stamhoofd/components/communication/CommunicationView.vue'), {}),
        }),
    });

    const canReviewJudicialRecords = computed(() => canOpenJudicialRecords({ auth: context.value.auth, platform: platform.value, organization: context.value.organization }));
    const judicialRecordsTab = createJudicialRecordsTab({ badge: useWaitingJudicialRecordsBadge(canReviewJudicialRecords) });

    const sharedMoreItems: TabBarItem[] = [];

    if (STAMHOOFD.CHANGELOG_URL) {
        sharedMoreItems.push(
            new TabBarItem({
                id: 'whats-new',
                icon: 'gift',
                name: $t('%xV'),
                badge: whatsNewBadge,
                action: async function () {
                    window.open(STAMHOOFD.CHANGELOG_URL![STAMHOOFD.fixedCountry ?? context.value.organization?.address?.country ?? ''] ?? STAMHOOFD.CHANGELOG_URL![''], '_blank');
                    whatsNewBadge.value = '';
                    localStorage.setItem('what-is-new', WhatsNewCount.toString());
                },
            }),
        );
    }

    if (STAMHOOFD.domains.documentation) {
        sharedMoreItems.push(
            new TabBarItem({
                id: 'documentation',
                icon: 'book',
                name: $t('%xW'),
                action: async function () {
                    window.open('https://' + LocalizedDomains.documentation, '_blank');
                },
            }),
        );
    }

    if (STAMHOOFD.NOLT_URL) {
        sharedMoreItems.push(
            new TabBarItem({
                id: 'feedback',
                icon: 'feedback',
                name: $t('%18'),
                action: async function () {
                    await openNolt(context.value, false);
                },
            }),
        );
    } else if (STAMHOOFD.FEEDBACK_URL) {
        sharedMoreItems.push(
            new TabBarItem({
                id: 'feedback',
                icon: 'feedback',
                name: $t('%18'),
                action: async function () {
                    window.open(STAMHOOFD.FEEDBACK_URL!, '_blank');
                },
            }),
        );
    }
    return new ComponentWithProperties(TabBarController, {
        tabs: computed(() => {
            const organization = context.value.organization;

            let tabs: (TabBarItem | TabBarItemGroup)[] = [
            ];

            if (STAMHOOFD.userMode === 'platform') {
                tabs.push(startTab);
            }

            if (organization?.meta.packages.useMembers) {
                if (context.value.auth.canAccessSomeMembershipGroup()) {
                    tabs.push(membersTab);
                }

                if (!manualFeatureFlag('disable-events', context.value, platform.value) && organization.meta.enableCalendar !== false) {
                    const eventTypes = getEventTypes({ platform: platform.value, organization });
                    if (eventTypes.length > 0) {
                        tabs.push(calendarTab);
                    }
                }
            }

            if (organization?.meta.packages.useWebshops && STAMHOOFD.domains.webshop) {
                if (context.value.auth.hasAccessRight(AccessRight.OrganizationCreateWebshops) || !!organization.webshops.find(w => context.value.auth.canAccessWebshop(w, PermissionLevel.Read))) {
                    tabs.push(webshopsTab);
                }
            }

            if (tabs.length === 0) {
                tabs.push(startTab);
            }

            const moreTab = new TabBarItemGroup({
                id: 'more',
                icon: 'category',
                name: $t('%GZ'),
                items: [
                    ...sharedMoreItems, // need to create a new array, don't pass directly!
                ],
            });

            if (canReviewJudicialRecords.value) {
                moreTab.items.unshift(judicialRecordsTab);
            }

            if (context.value.auth.hasFullAccess()) {
                moreTab.items.unshift(auditLogsTab);
                moreTab.items.unshift(documentsTab);
                moreTab.items.unshift(financesTab);
                moreTab.items.unshift(communicationTab);

                if (STAMHOOFD.userMode === 'organization') {
                    // In Stamhoofd we show settings in the top bar
                    tabs.push(settingsTab);
                } else {
                    moreTab.items.unshift(settingsTab);
                }
            } else {
                if (context.value.auth.hasAccessRight(AccessRight.OrganizationManagePayments)) {
                    moreTab.items.unshift(financesTab);
                }

                if (context.value.auth.hasAccessForSomeResourceOfType(PermissionsResourceType.Senders)
                    || context.value.auth.hasAccessRightForSomeResourceOfType(PermissionsResourceType.Senders, AccessRight.SendMessages)) {
                    moreTab.items.unshift(communicationTab);
                }
            }

            if (moreTab.items.length > 0) {
                tabs.push(moreTab);
            }

            if (STAMHOOFD.userMode === 'organization' && !organization!.meta.packages.useMembers && !organization!.meta.packages.useWebshops && !organization!.meta.packages.wasPaid) {
                if (context.value.auth.hasFullAccess()) {
                    // Override to onboarding
                    tabs = [onboardingTab, settingsTab];
                }
            }

            return tabs;
        }),
    });
}
</script>
