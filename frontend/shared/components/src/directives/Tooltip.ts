import { reportCaughtException } from '#errors/reportCaughtException';
import { ModalStackEventBus } from '#overlays/ModalStackEventBus.ts';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { ObjectDirective, Ref } from 'vue';
import { ref } from 'vue';
import Tooltip from '../overlays/Tooltip.vue';

type TooltipElement = HTMLElement & {
    $tooltipDisplayedComponent: null | ComponentWithProperties;
    $tooltipBindingValue: Ref<string> | undefined;
    $tooltipHoverTimer: number | undefined;
};

/** How long the mouse rests on an element before its tooltip shows. */
const hoverDelay = 200;

/** A focus this soon after a press on the element comes from the mouse, also where :focus-visible matches (inputs). */
const pointerFocusDelay = 500;

let lastId = 0;

function show(el: TooltipElement) {
    if (el.$tooltipDisplayedComponent || !el.isConnected || !el.$tooltipBindingValue?.value || typeof el.$tooltipBindingValue.value !== 'string') {
        return;
    }

    const rect = el.getBoundingClientRect();
    const id = 'tooltip-' + (++lastId);
    const describes = !el.hasAttribute('aria-describedby');

    const component = new ComponentWithProperties(Tooltip, {
        id,
        text: el.$tooltipBindingValue,
        x: rect.left,
        y: rect.bottom,
        wrapHeight: rect.height,
        // The directive can hide the tooltip before the modal stack has mounted it
        isCancelled: () => el.$tooltipDisplayedComponent !== component,
        // The tooltip also hides itself, on a click, scroll or Escape
        onHide: () => {
            if (describes && el.getAttribute('aria-describedby') === id) {
                el.removeAttribute('aria-describedby');
            }
            if (el.$tooltipDisplayedComponent === component) {
                el.$tooltipDisplayedComponent = null;
            }
        },
    });
    el.$tooltipDisplayedComponent = component;

    // Screen readers read the tooltip as the description of the element
    if (describes) {
        el.setAttribute('aria-describedby', id);
    }

    ModalStackEventBus.sendEvent('present', {
        components: [
            component,
        ],
        modalDisplayStyle: 'overlay',
    }).catch(reportCaughtException('browser.application.event_listener'));
}

function hide(el: TooltipElement) {
    const component = el.$tooltipDisplayedComponent;
    el.$tooltipDisplayedComponent = null;

    if (component) {
        try {
            const instance = component.vnode ? component.componentInstance() as { hide?: () => void } | null : null;
            if (instance?.hide) {
                instance.hide();
            } else {
                // Not mounted yet: it hides itself on mount (isCancelled)
                (component.properties as { onHide?: () => void }).onHide?.();
            }
        } catch (e) {
            // Ignore
            console.error(e);
        }
    }
}

/**
 * Shows a tooltip below the element while the mouse rests on it or while it has keyboard focus:
 * `v-tooltip="$t('%aRV')"`. An empty value shows no tooltip. Not on touch screens.
 */
const TooltipDirective: ObjectDirective<TooltipElement, string | null | undefined> = {
    beforeMount(el, binding) {
        let isMouseHover = false;
        let hasFocus = false;
        let lastPointerDown = 0;
        el.$tooltipDisplayedComponent = el.$tooltipDisplayedComponent ?? null;

        if ('ontouchstart' in window) {
            // Ignore on touch devices
            el.$tooltipBindingValue = undefined;
            return;
        }

        // Also without a text: it can get one later
        el.$tooltipBindingValue = ref(typeof binding.value === 'string' ? binding.value : '');

        el.addEventListener(
            'mouseover',
            () => {
                if (!isMouseHover) {
                    isMouseHover = true;

                    window.clearTimeout(el.$tooltipHoverTimer);
                    el.$tooltipHoverTimer = window.setTimeout(() => {
                        if (isMouseHover) {
                            show(el);
                        }
                    }, hoverDelay);
                }
            },
            { passive: true },
        );
        el.addEventListener(
            'mouseleave',
            () => {
                isMouseHover = false;
                window.clearTimeout(el.$tooltipHoverTimer);

                if (!hasFocus) {
                    hide(el);
                }
            },
            { passive: true },
        );
        el.addEventListener(
            'pointerdown',
            () => {
                lastPointerDown = Date.now();
            },
            { passive: true },
        );

        // Only for the keyboard: a click also focuses the element, and already shows the tooltip through the mouse
        el.addEventListener(
            'focusin',
            (event) => {
                if (Date.now() - lastPointerDown > pointerFocusDelay && event.target instanceof Element && event.target.matches(':focus-visible')) {
                    hasFocus = true;
                    show(el);
                }
            },
            { passive: true },
        );
        el.addEventListener(
            'focusout',
            () => {
                hasFocus = false;

                if (!isMouseHover) {
                    hide(el);
                }
            },
            { passive: true },
        );

        // Using the element with the keyboard hides the tooltip, as a click does: it would cover what opens
        el.addEventListener(
            'keydown',
            (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    hide(el);
                }
            },
            { passive: true },
        );
    },

    updated(el, binding) {
        if (el.$tooltipBindingValue) {
            el.$tooltipBindingValue.value = typeof binding.value === 'string' ? binding.value : '';

            if (!el.$tooltipBindingValue.value) {
                hide(el);
            }
        }
    },

    unmounted(el) {
        window.clearTimeout(el.$tooltipHoverTimer);
        hide(el);
    },
};

export default TooltipDirective;
