<template>
    <STButtonToolbar v-if="inToolbar && compact">
        <template v-if="icons.length || menu.length" #default>
            <LoadingButton v-for="item of icons" :key="item.name" :loading="item.loading ?? false">
                <button type="button" class="button text small column selected" :aria-label="item.name" :data-testid="item.testId" @click="item.action($event.currentTarget as HTMLElement)">
                    <span :class="'icon ' + item.icon" />
                </button>
            </LoadingButton>
            <button v-if="menu.length" type="button" class="button text small column selected" :aria-label="$t('%GZ')" data-testid="view-actions-more" @click="showMenu">
                <span class="icon more" />
            </button>
        </template>
        <template v-if="main" #main>
            <!-- STViewActionButton submits the form it is in -->
            <form novalidate @submit.prevent="main.action(($event as SubmitEvent).submitter!)">
                <STViewActionButton :action="{ type: 'action', text: main.name, icon: main.icon }" placement="navigation-bar" size="large" :loading="main.loading" :disabled="main.disabled" :data-testid="main.testId" />
            </form>
        </template>
    </STButtonToolbar>
    <STToolbar v-else-if="inToolbar">
        <template #right>
            <div v-if="icons.length || menu.length" class="view-actions-toolbar-icons">
                <STButton v-for="item of icons" :key="item.name" v-tooltip="item.name" variant="icon" :icon="item.icon" :label="item.name" :loading="item.loading" :data-testid="item.testId" @click="item.action($event.currentTarget as HTMLElement)" />
                <STButton v-if="menu.length" v-tooltip="$t('%GZ')" variant="icon" icon="more" :label="$t('%GZ')" data-testid="view-actions-more" @click="showMenu" />
            </div>
            <STButton v-if="main" variant="primary" :icon="main.icon" :loading="main.loading" :disabled="main.disabled" :data-testid="main.testId" @click="main.action($event.currentTarget as HTMLElement)">
                {{ main.name }}
            </STButton>
        </template>
    </STToolbar>
</template>

<script lang="ts" setup>
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STViewActionButton from '@stamhoofd/ui/actions/STViewActionButton.vue';
import { useIsMobile, useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import STToolbar from '@stamhoofd/ui/navigation/STToolbar.vue';
import LoadingButton from './LoadingButton.vue';
import STButtonToolbar from './STButtonToolbar.vue';
import type { SecondaryViewAction } from './viewActions.ts';
import { showViewActionsMenu, useViewActions } from './viewActions.ts';

/** The actions of a view at the bottom of the screen. Place it directly after the main element of the view. */
const props = defineProps<{
    actions: SecondaryViewAction[];
}>();

const compact = useIsMobile() || useIsPhone();
const { main, icons, menu, inToolbar } = useViewActions(() => props.actions, true);

async function showMenu(event: MouseEvent) {
    await showViewActionsMenu(menu.value, event, { xPlacement: compact ? 'right' : 'left', yPlacement: 'top' });
}
</script>

<style lang="scss" scoped>
.view-actions-toolbar-icons {
    display: flex;
    align-items: center;
    gap: 20px;
    min-height: 40px;

    &:not(:only-child) {
        padding: 0 10px;
    }
}
</style>
