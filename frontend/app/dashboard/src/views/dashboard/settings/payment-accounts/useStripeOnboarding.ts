import type { InjectionKey, Ref, ShallowRef } from 'vue';
import { inject, onActivated, onDeactivated, onMounted, provide, ref, shallowRef } from 'vue';

export type StripeOnboardingStep = 'company' | 'website' | 'payment-methods' | 'activity' | 'persons' | 'bank-account';

type StripeOnboarding = {
    /** All steps in order. The legal form decides whether we need the persons. */
    steps: Ref<StripeOnboardingStep[]>;
    /** Null in a view that isn't one of the steps. */
    current: Ref<StripeOnboardingStep | null>;
    /** The action of the button of the visible view. Null when the next step can't be opened from the progress. */
    continueHandler: ShallowRef<(() => Promise<void>) | null>;
};

const key = Symbol('stripeOnboarding') as InjectionKey<StripeOnboarding>;

/** Keeps which step is visible, for the progress above the steps. */
export function useProvideStripeOnboarding(): StripeOnboarding {
    const onboarding: StripeOnboarding = { steps: ref(['company']), current: ref(null), continueHandler: shallowRef(null) };
    provide(key, onboarding);
    return onboarding;
}

export function useStripeOnboarding() {
    return inject(key, null);
}

/** Marks the view as a step while it is visible. Use null for a view that isn't one of the steps. */
export function useStripeOnboardingStep(step: StripeOnboardingStep | null, continueHandler: (() => Promise<void>) | null = null) {
    const onboarding = useStripeOnboarding();
    if (!onboarding) {
        return;
    }

    const register = () => {
        onboarding.current.value = step;
        onboarding.continueHandler.value = continueHandler;
    };
    onMounted(register);
    onActivated(register);

    // The step itself stays the current one until the next view has loaded, so the progress doesn't flicker
    onDeactivated(() => {
        if (onboarding.continueHandler.value === continueHandler) {
            onboarding.continueHandler.value = null;
        }
    });
}
