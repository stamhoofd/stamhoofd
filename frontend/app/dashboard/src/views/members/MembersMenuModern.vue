<template>
    <div class="st-menu-modern st-view members-menu" data-testid="members-menu">
        <STNavigationBar :title="props.period ? period.period.name : $t('%1EH')" />

        <main>
            <h1 class="adjusted">
                <span>{{ props.period ? period.period.name : $t('%1EH') }}</span>
            </h1>

            <p v-if="period.id !== organization.period.id && period.period.startDate > organization.period.period.startDate && !canSetDefaultPeriod && period.period.switchDate" class="info-box small">
                {{ $t('%1X0', {switchDate: Formatter.date(period.period.switchDate)}) }}
            </p>

            <div class="block">
                <div class="items">
                    <button
                        v-for="(action, index) of visibleActions"
                        :key="action.icon + '-' + index"
                        class="menu-button button hover-box"
                        type="button"
                        :class="{ selected: 'route' in action ? checkRoute(action.route) : false }"
                        @click="'route' in action ? $navigate(action.route) : action.action($event)"
                    >
                        <span :class="'icon small ' + action.icon" />
                        <span>{{ action.title }}</span>

                        <div class="right">
                            <span v-for="(button, btnIndex) of action.buttons" :key="btnIndex" v-tooltip="button.title" :class="['button icon gray tiny hover-show ' + button.icon, { disabled: button.loading.value }]" @click.stop="button.action($event)" />
                            <span v-if="action.rightText ">{{ action.rightText }}</span>
                        </div>
                    </button>
                </div>
            </div>

            <p v-if="groupsWarning === 'none'" class="info-box" data-testid="period-no-groups-hint">
                {{ $t('%ZxS') }}
            </p>
            <p v-else-if="groupsWarning === 'no-access'" class="warning-box" data-testid="period-access-hint">
                {{ $t('%ZxM') }}
            </p>

            <GroupCategoryMenuBox :period="period" />

            <div v-if="!props.period" class="container footer">
                <hr>

                <button class="st-menu-item" type="button" @click="switchPeriod">
                    <span class="icon date-range" />
                    <div>
                        <h3>{{ period.period.prefix }}</h3>
                        <p v-if="period.period.suffix">
                            {{ period.period.suffix }}
                        </p>
                    </div>
                    <span class="icon right gray arrow-swap" />
                </button>
            </div>
        </main>
    </div>
</template>

<script setup lang="ts">
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { Request } from '@stamhoofd/common-networking';
import { ComponentWithProperties, defineRoute, defineRoutes, SplitViewController, useCheckRoute, useNavigate, useNavigationController, usePop, usePresent, useSplitViewController } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useFeatureFlag, useSetFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform';

import { usePatchOrganization } from '@stamhoofd/components/organizations/usePatchOrganization.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

import { useFetchOrganizationRegistrationPeriods } from '@stamhoofd/components/hooks/networking/useFetchOrganizationRegistrationPeriods.ts';
import { GroupType } from '@stamhoofd/structures/GroupType.js';
import { Organization } from '@stamhoofd/structures/Organization.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { OrganizationRegistrationPeriod, RegistrationPeriod, RegistrationPeriodList } from '@stamhoofd/structures/RegistrationPeriod.js';
import { Formatter } from '@stamhoofd/utility';
import { computed, onActivated, ref, resolveComponent, watch } from 'vue';

import { useCreateCategoryView } from '../dashboard/settings/hooks/useCreateCategoryView';
import { useCreateGroupView } from '../dashboard/settings/hooks/useCreateGroupView';
import GroupCategoryMenuBox from './GroupCategoryMenuBox.vue';

defineOptions({ name: 'MembersMenuModern' });

const props = withDefaults(defineProps<{
    period?: OrganizationRegistrationPeriod | null;
}>(), {
    period: null,
});
const currentComponent = resolveComponent('MembersMenuModern');

const context = useContext();
const $navigate = useNavigate();
const auth = useAuth();
const platform = usePlatform();

const hasFullAccess = computed(() => auth.hasFullAccess());
const period = computed(() => props.period ?? organization.value.period);

const tree = computed(() => {
    console.log('Recalculated tree');
    return period.value.getCategoryTree({
        permissions: context.value?.organizationPermissions,
    });
});

const organization = useRequiredOrganization();
const navigationController = useNavigationController();
const hasFeature = useFeatureFlag();
const setFeature = useSetFeatureFlag();

const createCategoryView = useCreateCategoryView();
const createGroupView = useCreateGroupView();
const rootCategory = computed(() => period.value.settings.rootCategory);

const showAll = computed(() => tree.value.getAllGroups().length > 1); // Ignore number of categories here, because you could have many categories, but still no access to any member

const groupsWarning = computed((): 'none' | 'no-access' | null => {
    const hasGroups = period.value.groups.some(g => g.type === GroupType.Membership && g.deletedAt === null);
    if (!hasGroups) {
        return 'none';
    }

    const hasVisibleItems = tree.value.categories.length > 0
        || tree.value.getAllGroups().length > 0
        || period.value.waitingLists.some(w => w.eventId === null && w.deletedAt === null && auth.canAccessGroup(w, PermissionLevel.Read, undefined, period.value));
    return hasVisibleItems ? null : 'no-access';
});

enum Routes {
    Checklist = 'checklist',
    Settings = 'instellingen',
    All = 'all',
    AllMembers = 'allMembers',
    Category = 'category',
    Group = 'group',
    Period = 'Period',
    GroupWithPeriod = 'groupWithPeriod',
    PlatformMemberships = 'aansluitingen',
    Communication = 'berichten',
    Trash = 'prullenmand',
    OrganizationRegistrationPeriods = 'instellingen/werkjaren',
}

defineRoute({
    url: 'p/@slug',
    name: Routes.Period,
    params: {
        slug: String,
    },
    component: (props: { period: OrganizationRegistrationPeriod }) => {
        return new ComponentWithProperties(SplitViewController, {
            root: new ComponentWithProperties(currentComponent, props),
        });
    },
    show: {
        getCustomShow() {
            if (!navigationController.value.navigationController) {
                console.error('Mssing navigationController parent navigation controller');
                return navigationController.value.push;
            }
            return navigationController.value.navigationController.push;
        },
    },
    paramsToProps: async (params) => {
        let periods: RegistrationPeriodList;
        try {
            periods = await fetchPeriods({ shouldRetry: false });
        } catch (e) {
            Toast.fromError(e).show();
            throw e;
        }

        const period = periods.organizationPeriods.find(p => Formatter.slug(p.period.name) === params.slug);

        if (!period) {
            throw new Error('Group not found');
        }
        return {
            period,
        };
    },
    propsToParams(props: { period: OrganizationRegistrationPeriod }) {
        return {
            params: {
                slug: Formatter.slug(props.period.period.name),
            },
        };
    },
});

defineRoutes([
    /* {
        url: 'berichten',
        name: Routes.Communication,
        show: 'detail',
        component: CommunicationView,
    }, */

    {
        url: Routes.Settings,
        show: 'detail',
        component: async () => (await import('../dashboard/settings/MembersSettingsView.vue')).default,
        defaultProperties: () => {
            return {
                period: props.period, // don't pass period.value here
            };
        },
        isDefault: hasFullAccess.value && !props.period && STAMHOOFD.userMode === 'organization' && !hasFeature('disabled-members-onboarding')
            ? { }
            : undefined,
    },

    {
        // should match after settings
        url: Routes.OrganizationRegistrationPeriods,
        present: 'popup',
        component: async () => (await import('@stamhoofd/components/periods/EditRegistrationPeriodsView.vue')).default,
        defaultProperties: () => {
            return {
                period: props.period, // don't pass period.value here
            };
        },
    },

    {
        url: Routes.Trash,
        show: 'detail',
        component: async () => (await import('../dashboard/groups/GroupTrashView.vue')).default,
        defaultProperties: () => {
            return {
                period: period.value,
            };
        },
    },
]);

defineRoute({
    url: 'allemaal',
    name: Routes.All,
    show: 'detail',
    component: async () => (await import('@stamhoofd/components/members/MembersTableView.vue')).default,
    defaultProperties: () => {
        return {
            periodId: period.value.period.id,
        };
    },
    isDefault: showAll.value
        ? {
                properties: {
                    periodId: period.value.period.id,
                },
            }
        : undefined,
});

defineRoute({
    url: 'alle-leden',
    name: Routes.AllMembers,
    show: 'detail',
    component: async () => (await import('@stamhoofd/components/members/MembersTableView.vue')).default,
    defaultProperties: () => {
        // No periodId and no customFilter: the backend automatically scopes to
        // members of the current organization (all periods) in organization mode.
        return {
            customTitle: $t('%Zcz'),
        };
    },
});

defineRoute({
    url: 'aansluitingen',
    name: Routes.PlatformMemberships,
    show: 'detail',
    component: async () => (await import('@stamhoofd/components/platform-memberships/PlatformMembershipsTableView.vue')).default,
    defaultProperties: () => {
        return {
            period: period.value.period,
        };
    },
});

const checkRoute = useCheckRoute();
const fetchPeriods = useFetchOrganizationRegistrationPeriods();
const present = usePresent();
const splitViewController = useSplitViewController();

// When this menu follows the organization's current period (no explicit period prop),
// the shown period can change while the menu is kept alive in the background (e.g. after
// marking another period as the current one from that period's own menu). The visible
// detail then still shows the old period, so we open the members overview of the new
// period. On a collapsed split view (e.g. mobile) the menu itself is shown and there is
// no detail to update, so we don't navigate.
let shouldOpenOverviewForNewPeriod = false;

function openOverviewForNewPeriodIfExpanded() {
    if (!shouldOpenOverviewForNewPeriod) {
        return;
    }
    // shouldCollapse() measures the split view width, so it is only meaningful while this
    // menu is actually on screen. While it is detached (kept alive in the background) we
    // keep the pending flag and retry once the menu is activated again.
    if (!splitViewController.value || splitViewController.value.$el?.isConnected !== true) {
        return;
    }
    shouldOpenOverviewForNewPeriod = false;
    if (!splitViewController.value.shouldCollapse()) {
        $navigate(Routes.All).catch(reportCaughtException('browser.dashboard.members_menu_modern'));
    }
}

watch(() => period.value.id, () => {
    // Only the current-period menu (no explicit period prop) follows organization.period.
    if (props.period) {
        return;
    }
    shouldOpenOverviewForNewPeriod = true;
    openOverviewForNewPeriodIfExpanded();
});

onActivated(openOverviewForNewPeriodIfExpanded);

async function startPeriod(p: RegistrationPeriod) {
    await present({
        components: [
            AsyncComponent(() => import('@stamhoofd/components/periods/StartNewRegistrationPeriodView.vue'), {
                period: p,
                callback: async () => {
                    const newList = await fetchPeriods({ shouldRetry: false, force: true });
                    const organizationPeriod = newList.organizationPeriods.find(o => o.period.id === p.id);

                    if (organizationPeriod) {
                        await $navigate(Routes.Period, {
                            properties: {
                                period: organizationPeriod,
                            },
                        });
                    }
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

function getPeriodDisabledReason(p: RegistrationPeriod, organizationPeriod: OrganizationRegistrationPeriod | undefined): string | false {
    if (p.id === period.value.period.id) {
        return $t('%1b0');
    }

    if (!organizationPeriod) {
        // Choosing this period starts it
        return hasFullAccess.value ? false : $t('%ZsC');
    }

    if (!auth.hasSomeAccessInPeriod(organizationPeriod)) {
        return $t('%ZsA');
    }

    return false;
}

async function switchPeriod(event: MouseEvent) {
    let periods: RegistrationPeriodList;
    try {
        periods = await fetchPeriods({ shouldRetry: false });
    } catch (e) {
        Toast.fromError(e).show();
        return;
    }

    const menu = new ContextMenu([
        periods.periods.map((p) => {
            const existing = periods.organizationPeriods.find(pp => pp.period.id === p.id);

            return new ContextMenuItem({
                name: p.name,
                disabled: getPeriodDisabledReason(p, existing),
                action: async () => {
                    if (existing) {
                        await $navigate(Routes.Period, {
                            properties: {
                                period: existing,
                            },
                        });
                        return true;
                    }
                    await startPeriod(p);
                    return true;
                },
            });
        }),

        ...(STAMHOOFD.userMode === 'organization' && hasFullAccess.value
            ? ([
                    [
                        new ContextMenuItem({
                            name: $t('%1Ux'),
                            icon: 'settings',
                            action: async () => {
                                await $navigate(Routes.OrganizationRegistrationPeriods);
                                return true;
                            },
                        }),
                    ],
                ])
            : []),
    ]);
    menu.show({ clickEvent: event }).catch(reportCaughtException('browser.navigation.context_menu'));
}

class ActionButton {
    icon: string;
    title: string;
    loading = ref(false);
    #action: (event: MouseEvent) => Promise<void> | void;

    constructor(options: {
        icon: string;
        title: string;
        action: (event: MouseEvent) => Promise<void> | void;
    }) {
        this.icon = options.icon;
        this.title = options.title;
        this.#action = options.action;
    }

    async action(event: MouseEvent) {
        if (this.loading.value) {
            return;
        }
        this.loading.value = true;
        try {
            await this.#action(event);
        } catch (e) {
            if (Request.isAbortError(e)) {
                return;
            }
            Toast.fromError(e).show();
        } finally {
            this.loading.value = false;
        }
    }
};

type Action = {
    icon: string;
    title: string;
    rightText?: string;

    /**
     * Prefer to keep under 'More'
     */
    hidden?: boolean;
    buttons?: ActionButton[];
} & (
    {
        route: Routes;
    } | {
        action: (event: MouseEvent) => Promise<void> | void;
    }
);

const canSetDefaultPeriod = computed(() => {
    if (!auth.hasFullAccess()) return false;

    if (period.value.id === organization.value.period.id) {
        return false;
    }
    if (STAMHOOFD.userMode === 'organization') {
        return true;
    }

    return (
        (period.value.period.startDate >= platform.value.period.startDate && !period.value.period.locked)
        && (!period.value.period.locked && (period.value.period.switchDate === null || period.value.period.switchDate < new Date()))
    );
});

const patchOrganization = usePatchOrganization();
const pop = usePop();
async function setDefaultPeriod() {
    // Patch organization period id
    try {
        await patchOrganization(Organization.patch({
            period: period.value,
        }));

        // The period
        Toast.success($t('%17o', { name: period.value.period.name })).show();
        await pop({ force: true });
    } catch (e) {
        Toast.fromError(e).show();
    }
}

const allActions = computed(() => {
    const list: Action[] = [];

    if (canSetDefaultPeriod.value) {
        list.push({
            icon: 'flag',
            title: $t('%8R'),
            action: async () => {
                if (!await CenteredMessage.confirm({
                    title: $t('%1YL'),
                    description: $t('%1dM'),
                    confirmText: $t('%1V3'),
                })) {
                    return;
                }
                await setDefaultPeriod();
                // return startPeriod(newestPeriod.value);
            },
        });
    }
    if (showAll.value) {
        list.push({
            icon: 'team',
            title: $t('%L8'),
            route: Routes.All,
        });
    }

    if (showAll.value && STAMHOOFD.userMode === 'platform') {
        // this could actually be intersting for users with only 1 group (showAll is false)
        // but for now we choose to hide it (avoid unnecessary complexity)
        list.push({
            icon: 'membership-filled',
            title: $t('%1Nt'),
            route: Routes.PlatformMemberships,
            hidden: true,
        });
    }

    if (auth.hasFullAccess()) {
        // Checklist
        if (STAMHOOFD.userMode === 'organization' && !props.period) {
            list.push({
                icon: 'success',
                title: $t('%Wo'),
                route: Routes.Settings,
                hidden: hasFeature('disabled-members-onboarding'),
                buttons: !hasFeature('disabled-members-onboarding')
                    ? [
                            new ActionButton({
                                icon: 'close',
                                title: $t('%1Ys'),
                                action: async () => {
                                    await setFeature('disabled-members-onboarding', true);
                                },
                            }),
                        ]
                    : [],
            });
        }

        list.push({
            icon: 'settings',
            title: $t('%1Zz'),
            route: Routes.Settings,
            hidden: true,
        });

        // Lists every member of the organization across all periods (organization mode only).
        // In platform mode members are not scoped to a single organization, so this makes no sense.
        // Only shown on the current period menu (!props.period): when viewing a specific historical
        // period an all-periods list would be confusing.
        if (STAMHOOFD.userMode === 'organization' && !props.period) {
            list.push({
                icon: 'group',
                title: $t('%Zcz'),
                route: Routes.AllMembers,
                hidden: true,
            });
        }
    }

    if (rootCategory.value && auth.canCreateGroupInCategory(rootCategory.value)) {
        // A root category either holds subcategories or groups directly, never both
        list.push({
            icon: 'folder-add',
            title: $t('%LN'),
            hidden: true,
            action: async () => {
                await createCategoryView(period.value, rootCategory.value!);
            },
        });

        if (rootCategory.value.categoryIds.length === 0) {
            list.push({
                icon: 'add',
                title: $t('%LD'),
                hidden: true,
                action: async () => {
                    await createGroupView(period.value, rootCategory.value!);
                },
            });
        }
    }

    if (auth.hasFullAccess()) {
        list.push({
            icon: 'trash',
            title: $t('%CR'),
            route: Routes.Trash,
            hidden: true,
        });
    }

    return list;
});

const hiddenActions = computed(() => {
    return allActions.value.filter(a => !!a.hidden);
});

const visibleActions = computed(() => {
    const base = allActions.value.filter(a => !a.hidden);

    if (hiddenActions.value.length > 0) {
        // Add to more
        base.push({
            icon: 'more',
            title: $t('%GZ'),
            action: async (event) => {
                const menu = new ContextMenu([
                    hiddenActions.value.map((a) => {
                        return new ContextMenuItem({
                            icon: a.icon,
                            name: a.title,
                            rightText: a.rightText,
                            action: async () => {
                                if ('route' in a) {
                                    await $navigate(a.route);
                                } else {
                                    await a.action(event);
                                }
                            },
                        });
                    }),
                ]);

                await menu.show({
                    button: event.currentTarget as HTMLElement,
                });
            },
        });
    }

    return base;
});

</script>
