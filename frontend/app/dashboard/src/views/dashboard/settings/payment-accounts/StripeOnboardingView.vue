<template>
    <div class="stripe-onboarding-view">
        <STSteps class="progress" :titles="steps.map(s => titles[s])" :current="currentIndex" :can-continue="!!continueHandler" :hide-steps="current === null" data-testid="stripe-steps" @select="selectStep" />
        <div class="main">
            <FramedComponent :key="root.key" :root="root" />
        </div>
    </div>
</template>

<script lang="ts" setup>
import type { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { FramedComponent } from '@stamhoofd/browser-navigation';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import STSteps from '@stamhoofd/ui/navigation/STSteps.vue';
import { computed } from 'vue';
import type { StripeOnboardingStep } from './useStripeOnboarding';
import { useProvideStripeOnboarding } from './useStripeOnboarding';

/** Shows the progress above the steps to create a Stripe account. */
const props = withDefaults(defineProps<{
    /** A NavigationController with the first step, or with a view before it */
    root: ComponentWithProperties;
    /** How many views come before the first step. */
    viewsBeforeSteps?: number;
}>(), {
    viewsBeforeSteps: 0,
});

const titles: Record<StripeOnboardingStep, string> = {
    'company': $t('%zM'),
    'website': $t('%Zr2'),
    'payment-methods': $t('%O7'),
    'activity': $t('%1IR'),
    'persons': $t('%aJ2'),
    'bank-account': $t('%zN'),
};

const { steps, current, continueHandler } = useProvideStripeOnboarding(
    // The last step doesn't allow going back while it creates the account
    step => goBackTo(steps.value.indexOf(step), { force: true }),
);
const currentIndex = computed(() => current.value ? Math.max(0, steps.value.indexOf(current.value)) : 0);

function selectStep(index: number) {
    if (index > currentIndex.value) {
        continueHandler.value?.().catch(reportCaughtException('browser.dashboard.stripe_onboarding_view'));
        return;
    }
    goBackTo(index).catch(reportCaughtException('browser.dashboard.stripe_onboarding_view'));
}

async function goBackTo(index: number, options: { force?: boolean } = {}) {
    // Every step before the last one is a single view, so its index gives its position in the navigation controller
    const navigationController = props.root.componentInstance() as InstanceType<typeof NavigationController> | null;
    await navigationController?.pop({ ...options, count: navigationController.components.length - 1 - props.viewsBeforeSteps - index });
}

defineExpose({
    shouldNavigateAway: () => props.root.shouldNavigateAway(),
    returnToHistoryIndex: () => props.root.returnToHistoryIndex(),
});
</script>

<style lang="scss" scoped>
.stripe-onboarding-view {
    --progress-height: 44px;
    --saved-st-safe-area-top: var(--st-safe-area-top, 0px);

    position: relative;

    > .progress {
        position: absolute;
        top: var(--saved-st-safe-area-top);
        left: 0;
        right: 0;
        z-index: 1;
        height: var(--progress-height);
    }

    // The views keep their own size and leave room for the progress. Own stacking context, so they never cover it.
    > .main {
        --st-safe-area-top: calc(var(--saved-st-safe-area-top) + var(--progress-height));

        position: relative;
        z-index: 0;
    }
}
</style>
