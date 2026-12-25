import { useNavigationController } from '@stamhoofd/browser-navigation';
import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import type { ComputedRef } from 'vue';
import { computed, getCurrentInstance, inject, onDeactivated, provide, ref, watch } from 'vue';

const filledStepKey = 'form_step_filled';

/** The steps that were already submitted once, per flow. */
const submittedSteps = new WeakMap<object, Set<string>>();

/** Inputs that never open the virtual keyboard */
const inputTypesWithoutKeyboard = ['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'];
const keyboardInputSelector = [
    `input${inputTypesWithoutKeyboard.map(type => `:not([type="${type}"])`).join('')}:not(:disabled, [readonly])`,
    'textarea:not(:disabled, [readonly])',
    '[contenteditable="true"]',
].join(', ');

/**
 * Tells the step inside this view (or inside the given component) whether it was already filled in when it opened, for
 * example with the details of a previous order. The button of the step then stays visible while scrolling. Steps the user
 * comes back to within the same flow are recognized without this.
 */
export function provideFilledStep(filled: boolean, component?: ComponentWithProperties) {
    if (component) {
        component.provide[filledStepKey] = filled;
    } else {
        provide(filledStepKey, filled);
    }
}

/** Whether the element contains an input that opens the virtual keyboard, which leaves little room for a floating button. */
function useHasKeyboardInput(getElement: () => HTMLElement | null) {
    const hasKeyboardInput = ref(false);

    watch(getElement, (element, _, onCleanup) => {
        if (!element) {
            hasKeyboardInput.value = false;
            return;
        }
        const update = () => {
            hasKeyboardInput.value = element.querySelector(keyboardInputSelector) !== null;
        };
        update();

        // Inputs can appear later, after loading or after choosing an option
        const observer = new MutationObserver(update);
        observer.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'readonly', 'type', 'contenteditable'] });
        onCleanup(() => observer.disconnect());
    }, { immediate: true, flush: 'post' });

    return hasKeyboardInput;
}

/**
 * Decides whether the button of a step of a flow comes after the form instead of staying visible at the bottom. That is
 * only the case the first time, for a step with inputs that open the virtual keyboard. The last step always keeps its
 * button visible.
 */
export function useStepButton(getAction: () => ViewAction, getTitle: () => string, getForm: () => HTMLElement | null): { afterForm: ComputedRef<boolean>; markSubmitted: () => void } {
    const flow = useNavigationController().value as object | undefined;
    const viewName = getCurrentInstance()?.parent?.type.__name ?? '';
    // The same view can be used for more than one step
    const getStep = () => `${viewName}:${getTitle()}`;
    const isSubmitted = () => !!flow && !!submittedSteps.get(flow)?.has(getStep());

    const hasKeyboardInput = useHasKeyboardInput(getForm);
    const filled = ref(inject(filledStepKey, false) || isSubmitted());

    // Not while the step is visible: an error keeps the user in the same step, where the button should not move
    onDeactivated(() => {
        filled.value ||= isSubmitted();
    });

    return {
        afterForm: computed(() => {
            const action = getAction();
            return action.type === 'next' && !action.last && !filled.value && hasKeyboardInput.value;
        }),
        markSubmitted: () => {
            if (!flow) {
                return;
            }
            const steps = submittedSteps.get(flow) ?? new Set();
            submittedSteps.set(flow, steps.add(getStep()));
        },
    };
}
