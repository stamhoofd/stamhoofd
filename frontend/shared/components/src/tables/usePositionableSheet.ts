import { loadAsyncComponent } from '#containers/AsyncComponent.ts';
import type { PushOptions } from '@stamhoofd/browser-navigation';
import { usePresent } from '@stamhoofd/browser-navigation';

export type PositionableSheetOptions = {
    innerPadding?: number; // Padding inside the sheet
    width?: number;
    padding?: number;
    position?: 'fixed' | 'absolute';
    yPlacement?: 'bottom' | 'top';
    minimumHeight?: number;
};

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
    let bottom = 0;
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

    const remainingHeight = clientHeight - top;
    const remainingHeightTop = clientHeight - (clientHeight - bounds.top + padding);
    const minimumHeight = options?.minimumHeight ?? Math.min(300, 0.25 * clientHeight);
    if ((remainingHeight < minimumHeight && remainingHeightTop > remainingHeight) || (yPlacement === 'top' && !(remainingHeightTop < minimumHeight && remainingHeight > remainingHeightTop))) {
        // Switch up
        top = 0;
        bottom = clientHeight - bounds.top + padding;
        yPlacement = 'top';
    }

    return {
        style: '--sheet-position: ' + (options?.position ?? 'fixed') + '; ' + horizontalPosition + '; --sheet-position-top: ' + top.toFixed(1) + 'px; --sheet-position-bottom: ' + bottom.toFixed(1) + 'px; --sheet-vertical-padding: 15px; --st-popup-width: ' + width.toFixed(1) + 'px; --st-sheet-width: ' + width.toFixed(1) + 'px; --st-menu-sheet-width: ' + width.toFixed(1) + 'px; --st-menu-sheet-wide-width: ' + wideWidth.toFixed(1) + 'px; ' + suffix,
        class: 'y-' + yPlacement,
    };
}

export function usePositionableSheet() {
    const present = usePresent();

    return {
        /**
         * Opens the components below the element that was clicked. An AsyncComponent loads first, so the sheet opens
         * at the size of its view instead of at the size of a loading view.
         */
        presentPositionableSheet: async (event: MouseEvent, options: PushOptions, positionOptions?: PositionableSheetOptions) => {
            // Before waiting: the event has no currentTarget anymore once it was handled
            const position = calculateModalPosition(event, positionOptions);
            const components = await Promise.all(options.components.map(component => loadAsyncComponent(component)));
            await present({
                modalDisplayStyle: 'popup',
                modalClass: 'positionable-sheet ' + position.class,
                modalCssStyle: position.style,
                ...options,
                components,
            });
        },
    };
}
