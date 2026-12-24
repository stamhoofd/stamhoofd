<template>
    <PlatformLogo v-if="!organization && (app === 'auto' || (app === 'registration' && !canSwitch))" />
    <OrganizationLogo v-else-if="(!canSwitch && organization)" :organization="organization" />
    <button v-else class="organization-switcher" :class="{small}" type="button" @click="open">
        <ContextLogo :organization="organization" :app="app" />
        <div>
            <h1>
                <span data-testid="app-name">{{ getAppTitle(app, organization, small ? 'small-bar' : 'bar') }}</span><span v-if="small" class="icon arrow-down-small gray" />
            </h1>
            <h2 v-if="!small && getAppDescription(app, organization, 'bar') && canSwitch">
                <span>{{ getAppDescription(app, organization, 'bar') }}</span>
                <span v-if="canSwitch" class="icon arrow-down-small gray" />
                <span v-else class="icon dot" />
            </h2>
        </div>
    </button>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';

import { useOrganization } from '#hooks/useOrganization';
import { usePresentLoaded } from '#containers/usePresentLoaded.ts';
import { filterBottomSheetWidth } from '#filters/components/useFilterListSheet.ts';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { returnFocusOnClose, usePositionableSheet } from '#tables/usePositionableSheet';
import { useAppContext, useAppData } from './appContext';
import ContextLogo from './ContextLogo.vue';
import { useContextOptions } from './hooks/useContextOptions';

import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import OrganizationLogo from './OrganizationLogo.vue';
import PlatformLogo from './PlatformLogo.vue';

const organization = useOrganization();
const app = useAppContext();
const { presentPositionableSheet } = usePositionableSheet();
const presentLoaded = usePresentLoaded();
const deviceWidth = useDeviceWidth();
const { getAppTitle, getAppDescription } = useAppData();
const { hasAdminOption, getDefaultOptions } = useContextOptions();

const options = getDefaultOptions();
const hasAdmin = hasAdminOption();
const canSwitch = options.length > 1
    || (
        // Can switch if only one option, and the option differs from the current app (move away from an option you normally cannot navigate to)
        options.length === 1
        && (
            ((options[0].organization?.id ?? null) !== (organization.value?.id ?? null) && !STAMHOOFD.singleOrganization)
            || (options[0].app !== app && options[0].app !== 'auto' && app !== 'auto')
        )
    )
    || hasAdmin
    || (
        STAMHOOFD.userMode === 'organization'
        && AppManager.shared.isOnDashboardDomain
    );

withDefaults(
    defineProps<{
        small?: boolean;
    }>(),
    {
        small: false,
    },
);

const open = async (event: MouseEvent) => {
    if (!canSwitch) {
        return;
    }

    const selector = new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('./OrganizationAppSelector.vue'), {}),
    }, {
        provide: {
            reactive_navigation_disable_url: true,
        },
    });

    if (deviceWidth.value <= filterBottomSheetWidth) {
        returnFocusOnClose(selector, event.currentTarget as HTMLElement);
        // The bottom sheet slides up at the height of its first view, so load that view first
        await presentLoaded({ components: [selector], modalDisplayStyle: 'bottom-sheet' });
        return;
    }
    await presentPositionableSheet(event, { components: [selector] }, { padding: 25 });
};
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use '@stamhoofd/scss/base/text-styles.scss';

.organization-switcher {
    display: grid;
    grid-template-columns: calc(var(--block-width, 40px) + 15px) 1fr;
    align-items: center;
    text-align: left;

    &:active {
        opacity: 0.4;
    }

    touch-action: manipulation;
    -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
    cursor: pointer;

    > figure {
        min-width: 0;
        padding-right: 15px;
    }

    &.small {
        --block-width: 30px;

        > div h1 {
            font-size: 16px;
        }
    }

    > div {
        min-width: 0;

        h1 {
            font-size: 16px;
            line-height: 1;
            font-weight: $font-weight-semibold;
            max-width: auto;
            width: 100%;
            height: 20px;

            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
            min-width: 0;
            max-width: auto;

            @media (max-width: 600px) {
                font-size: 21px;
                margin-bottom: 3px;
            }
        }

        h2 {
            color: $color-gray-4;
            font-size: 13px;
            line-height: 1;
            overflow: hidden;
            display: flex;
            align-items: center;
            margin-bottom: -6px; // Fix alignment

            > span:first-child {
                overflow: hidden;
                white-space: nowrap;
                text-overflow: ellipsis;
                max-width: auto;
                min-width: none;
            }

            > span:last-child {
                min-width: 24px;
            }
        }
    }
}
</style>
