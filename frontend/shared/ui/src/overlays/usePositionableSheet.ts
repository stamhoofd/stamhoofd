import type { ComponentWithProperties, PushOptions } from '@stamhoofd/browser-navigation';
import { usePresent } from '@stamhoofd/browser-navigation';
import type { VNode } from 'vue';
import { nextTick } from 'vue';

export type PositionableSheetOptions = {
    innerPadding?: number; // Padding inside the sheet
    width?: number;
    padding?: number;
    position?: 'fixed' | 'absolute';
    yPlacement?: 'bottom' | 'top';
    /** The height that always fits. By default a quarter of the window, at most 300. */
    minimumHeight?: number;
    /** Lines the edge of the sheet up with the left (start) or right (end) edge of the button. By default, the content of the sheet lines up with the left edge. */
    align?: 'start' | 'end';
};

/** Up to and including this window width, a positionable sheet opens as a bottom sheet. ModalStackComponent only shows bottom sheets up to the same width. */
export const bottomSheetMaxWidth = 800;

/** Width of a positionable sheet without a width option, and of an STMenu with `width="wide"` in a narrower sheet. */
const defaultWidth = 400;

function calculateModalPosition(event: MouseEvent, options?: PositionableSheetOptions) {
    const padding = options?.padding ?? 15;
    const innerPadding = options?.innerPadding ?? 15;
    let yPlacement = options?.yPlacement ?? 'bottom';

    let width = options?.width ?? defaultWidth;
    const button = event.currentTarget as HTMLElement;
    const bounds = button.getBoundingClientRect();
    const win = window,
        doc = document,
        docElem = doc.documentElement,
        body = doc.getElementsByTagName('body')[0],
        clientWidth = win.innerWidth || docElem.clientWidth || body.clientWidth,
        clientHeight = win.innerHeight || docElem.clientHeight || body.clientHeight;

    let left = bounds.left - innerPadding;
    if (options?.align === 'start') {
        left = bounds.left;
    } else if (options?.align === 'end') {
        left = Math.max(innerPadding, bounds.right - width);
    }

    if (left + width > clientWidth - innerPadding) {
        left = clientWidth - innerPadding - width;

        if (left < innerPadding) {
            left = innerPadding;
            width = clientWidth - innerPadding * 2;
        }
    }

    // A wide STMenu in the sheet grows to the right. Without room for it there, the sheet is anchored at its right
    // edge, so the menu grows to the left. A sheet positioned absolutely only grows to the right.
    let wideWidth = Math.max(width, Math.min(defaultWidth, clientWidth - innerPadding * 2));
    let anchorRight = false;
    if (left + wideWidth > clientWidth - innerPadding) {
        if (options?.position === 'absolute') {
            wideWidth = Math.max(width, clientWidth - innerPadding - left);
        } else {
            anchorRight = true;
        }
    }
    const horizontalPosition = anchorRight
        ? '--sheet-position-right: ' + (clientWidth - left - width).toFixed(1) + 'px'
        : '--sheet-position-left: ' + left.toFixed(1) + 'px';

    let top = bounds.top + bounds.height + padding;
    // A long sheet stops this far from the bottom of the window, and its list scrolls
    let bottom = padding;
    let vh: string | undefined;

    if (options?.position === 'absolute') {
        vh = '1%';

        // Since top = 0, means relative to our offsetParent, we need to adjust the top and left values to account for our offset parent's position
        const stackComponent = button.closest('.modal-stack-component') as HTMLElement;
        if (stackComponent) {
            const offsetParent = stackComponent.offsetParent as HTMLElement;
            if (offsetParent) {
                const offsetBounds = offsetParent.getBoundingClientRect();
                left -= offsetBounds.left;
                top -= offsetBounds.top;
            } else {
                top += window.scrollY;
            }
        } else {
            top += window.scrollY;
        }
    }

    let suffix = '';
    if (vh) {
        suffix = `; --vh: ${vh};`;
    }

    // The room for the sheet, with the margin to the edge of the window
    const remainingHeight = clientHeight - top - padding;
    const remainingHeightTop = bounds.top - padding * 2;
    const minimumHeight = options?.minimumHeight ?? Math.min(300, 0.25 * clientHeight);
    if ((remainingHeight < minimumHeight && remainingHeightTop > remainingHeight) || (yPlacement === 'top' && !(remainingHeightTop < minimumHeight && remainingHeight > remainingHeightTop))) {
        // Switch up
        top = padding;
        bottom = clientHeight - bounds.top + padding;
        yPlacement = 'top';
    }

    // Without enough room on both sides, the sheet covers a part of the button instead of its own buttons
    if (options?.position !== 'absolute') {
        const lastStart = Math.max(padding, clientHeight - padding - minimumHeight);
        if (yPlacement === 'top') {
            bottom = Math.min(bottom, lastStart);
        } else {
            top = Math.min(top, lastStart);
        }
    }

    return {
        style: '--sheet-position: ' + (options?.position ?? 'fixed') + '; ' + horizontalPosition + '; --sheet-position-top: ' + top.toFixed(1) + 'px; --sheet-position-bottom: ' + bottom.toFixed(1) + 'px; --sheet-vertical-padding: 15px; --st-popup-width: ' + width.toFixed(1) + 'px; --st-sheet-width: ' + width.toFixed(1) + 'px; --st-menu-sheet-width: ' + width.toFixed(1) + 'px; --st-menu-sheet-wide-width: ' + wideWidth.toFixed(1) + 'px; ' + suffix,
        class: 'y-' + yPlacement,
    };
}

/**
 * Once the sheet is gone, the focus goes back to the button or pill that opened it. Not when something else got the
 * focus in the meantime, such as a field that was clicked outside the sheet.
 */
function returnFocusOnClose(component: ComponentWithProperties, opener: HTMLElement) {
    const previous = component.properties.onVnodeUnmounted as ((vnode: VNode) => void) | undefined;
    component.properties.onVnodeUnmounted = (vnode: VNode) => {
        previous?.(vnode);
        // The sheet stays in the page while it animates out, and its menu can still move the focus inside it on the next tick
        const closing = vnode.el instanceof Element ? (vnode.el.closest('.positionable-sheet') ?? vnode.el) : null;
        nextTick(() => {
            const focused = document.activeElement;
            if (opener.isConnected && (!focused || focused === document.body || closing?.contains(focused))) {
                opener.focus({ preventScroll: true });
            }
        }).catch(console.error);
    };
}

/** Presents positionable sheets with the `present` of the surrounding navigation. */
export function usePositionableSheet() {
    return createPositionableSheet<void>(usePresent());
}

/** `present` opens the components, such as after loading them first. */
export function createPositionableSheet<Result>(present: (options: PushOptions) => Promise<Result>) {
    return {
        /**
         * Opens the components below the element that was clicked, or in a bottom sheet on a phone (see
         * bottomSheetMaxWidth), which ignores `positionOptions`. Once the sheet closes, the focus goes back to the
         * element that was clicked.
         */
        presentPositionableSheet: async (event: MouseEvent, options: PushOptions, positionOptions?: PositionableSheetOptions) => {
            // Before waiting: the event has no currentTarget anymore once it was handled
            const component = options.components[options.components.length - 1];
            if (event.currentTarget instanceof HTMLElement && component) {
                returnFocusOnClose(component, event.currentTarget);
            }
            if (document.documentElement.clientWidth <= bottomSheetMaxWidth) {
                return await present({ ...options, modalDisplayStyle: 'bottom-sheet' });
            }
            const position = calculateModalPosition(event, positionOptions);
            return await present({
                modalDisplayStyle: 'popup',
                modalClass: 'positionable-sheet ' + position.class,
                modalCssStyle: position.style,
                ...options,
            });
        },
    };
}
