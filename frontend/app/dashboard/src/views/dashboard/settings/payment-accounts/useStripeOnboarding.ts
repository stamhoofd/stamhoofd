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
    /** Goes back to an earlier step, which shows the error about what was filled in there. */
    returnToStep: (step: StripeOnboardingStep, error: unknown) => Promise<void>;
    /** Until the step is visible again. */
    returnError: ShallowRef<{ step: StripeOnboardingStep; error: unknown } | null>;
};

const key = Symbol('stripeOnboarding') as InjectionKey<StripeOnboarding>;

/** Keeps which step is visible, for the progress above the steps. */
export function useProvideStripeOnboarding(goBack: (step: StripeOnboardingStep) => Promise<void>): StripeOnboarding {
    const returnError: StripeOnboarding['returnError'] = shallowRef(null);
    const onboarding: StripeOnboarding = {
        steps: ref(['company']),
        current: ref(null),
        continueHandler: shallowRef(null),
        returnError,
        returnToStep: async (step, error) => {
            returnError.value = { step, error };
            await goBack(step);
        },
    };
    provide(key, onboarding);
    return onboarding;
}

export function useStripeOnboarding() {
    return inject(key, null);
}

/**
 * Marks the view as a step while it is visible. Use null for a view that isn't one of the steps.
 *
 * @param showError Shows an error of a later step about what was filled in here.
 */
export function useStripeOnboardingStep(step: StripeOnboardingStep | null, continueHandler: (() => Promise<void>) | null = null, showError?: (error: unknown) => void) {
    const onboarding = useStripeOnboarding();
    if (!onboarding) {
        return;
    }

    const register = () => {
        onboarding.current.value = step;
        onboarding.continueHandler.value = continueHandler;

        const returnError = onboarding.returnError.value;
        if (returnError && returnError.step === step) {
            onboarding.returnError.value = null;
            showError?.(returnError.error);
        }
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
