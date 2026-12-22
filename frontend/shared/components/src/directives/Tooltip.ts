import { reportCaughtException } from '#errors/reportCaughtException';
import { ModalStackEventBus } from '#overlays/ModalStackEventBus.ts';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { ObjectDirective, Ref } from 'vue';
import { ref } from 'vue';
import Tooltip from '../overlays/Tooltip.vue';

type TooltipElement = HTMLElement & {
    $tooltipDisplayedComponent: null | ComponentWithProperties;
    $tooltipBindingValue: Ref<string> | undefined;
};

/** How long the mouse rests on an element before its tooltip shows. */
const hoverDelay = 200;

let lastId = 0;

function show(el: TooltipElement) {
    if (el.$tooltipDisplayedComponent || !el.$tooltipBindingValue?.value || typeof el.$tooltipBindingValue.value !== 'string') {
        return;
    }

    const rect = el.getBoundingClientRect();
    const id = 'tooltip-' + (++lastId);

    el.$tooltipDisplayedComponent = new ComponentWithProperties(Tooltip, {
        id,
        text: el.$tooltipBindingValue,
        x: rect.left,
        y: rect.bottom,
        wrapHeight: rect.height,
    });

    // Screen readers read the tooltip as the description of the element
    if (!el.hasAttribute('aria-describedby')) {
        el.setAttribute('aria-describedby', id);
    }

    ModalStackEventBus.sendEvent('present', {
        components: [
            el.$tooltipDisplayedComponent,
        ],
        modalDisplayStyle: 'overlay',
    }).catch(reportCaughtException('browser.application.event_listener'));
}

function hide(el: TooltipElement) {
    if (el.$tooltipDisplayedComponent) {
        if (el.$tooltipDisplayedComponent.vnode) {
            try {
                (el.$tooltipDisplayedComponent.componentInstance() as any)?.hide();
            } catch (e) {
                // Ignore
                console.error(e);
            }
        }
        if (el.getAttribute('aria-describedby')?.startsWith('tooltip-')) {
            el.removeAttribute('aria-describedby');
        }
    }
    el.$tooltipDisplayedComponent = null;
}

/**
 * Shows a tooltip below the element while the mouse rests on it or while it has keyboard focus:
 * `v-tooltip="$t('…')"`. An empty value shows no tooltip. Not on touch screens.
 */
const TooltipDirective: ObjectDirective<TooltipElement, string | null | undefined> = {
    beforeMount(el, binding) {
        let isMouseHover = false;
        let hasFocus = false;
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

                    setTimeout(() => {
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

                if (!hasFocus) {
                    hide(el);
                }
            },
            { passive: true },
        );

        // Only for the keyboard: a click also focuses a button, and already shows the tooltip through the mouse
        el.addEventListener(
            'focusin',
            (event) => {
                if (event.target instanceof Element && event.target.matches(':focus-visible')) {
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
        hide(el);
    },
};

export default TooltipDirective;
