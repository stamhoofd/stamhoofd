<template>
    <STButtonToolbar v-if="main && compact">
        <template #main>
            <!-- STViewActionButton submits the form it is in -->
            <form novalidate @submit.prevent="main.action(($event as SubmitEvent).submitter!)">
                <STViewActionButton :action="{ type: 'action', text: main.name, icon: main.icon }" placement="navigation-bar" size="large" :loading="main.loading" :disabled="main.disabled" :data-testid="main.testId" />
            </form>
        </template>
    </STButtonToolbar>
    <STToolbar v-else-if="main">
        <template #right>
            <STButton variant="primary" :icon="main.icon" :loading="main.loading" :disabled="main.disabled" :data-testid="main.testId" @click="main.action($event.currentTarget as HTMLElement)">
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
import STButtonToolbar from './STButtonToolbar.vue';
import type { SecondaryViewAction } from './viewActions.ts';
import { useViewActions } from './viewActions.ts';

/** The main button of a view at the bottom of the screen, if it has one. The ViewNavigationBar shows the other actions. Place it directly after the main element of the view. */
const props = defineProps<{
    actions: SecondaryViewAction[];
}>();

const compact = useIsMobile() || useIsPhone();
const { main } = useViewActions(() => props.actions);
</script>
