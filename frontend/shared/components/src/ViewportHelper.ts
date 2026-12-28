import { getKeyboardViewport, getOverlaidKeyboardHeight, getVirtualKeyboard, isTextField, opensKeyboard } from '@stamhoofd/browser-navigation/KeyboardViewport.js';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';

export class ViewportHelper {
    static currentVh: number | null = null;
    /** How far down the page is visible: up to the keyboard, or the end of the page. Null before the first change. */
    static visibleBottom: number | null = null;
    static modern = false;
    static supportsDvh = this.checkDvh();

    static checkDvh() {
        // Do not measure an element: Safari can still say 0 while it starts
        return CSS.supports('height', '100dvh');
    }

    static getScrollElement(element: HTMLElement): HTMLElement {
        const style = window.getComputedStyle(element);
        if (style.overflowY == 'scroll' || style.overflow == 'scroll' || style.overflow == 'auto' || style.overflowY == 'auto' || style.overflow == 'overlay' || style.overflowY == 'overlay') {
            return element;
        } else {
            if (!element.parentElement) {
                return document.documentElement;
            }
            return this.getScrollElement(element.parentElement);
        }
    }

    static getScrollXElement(element: HTMLElement): HTMLElement {
        const style = window.getComputedStyle(element);
        if (style.overflowX == 'scroll' || style.overflow == 'scroll' || style.overflow == 'auto' || style.overflowX == 'auto' || style.overflow == 'overlay' || style.overflowX == 'overlay') {
            return element;
        } else {
            if (!element.parentElement) {
                return document.documentElement;
            }
            return this.getScrollXElement(element.parentElement);
        }
    }

    static setup(modern = true) {
        this.modern = modern;
        const isPrerender = navigator.userAgent.toLowerCase().indexOf('prerender') !== -1;

        if (isPrerender) {
            return;
        }
        if (!AppManager.shared.isNative) {
            const virtualKeyboard = getVirtualKeyboard();
            if (AppManager.shared.getOS() === 'android') {
                this.resizePageForKeyboard();
            } else if (virtualKeyboard) {
                // Chromium on a tablet with Windows or ChromeOS, or on Android when it asks for the desktop site
                virtualKeyboard.overlaysContent = true;
            }
        }

        // First we get the viewport height and we multiple it by 1% to get a value for a vh unit
        this.setVh(window.innerHeight ?? document.body.clientHeight);

        const w = window;
        if (w.visualViewport) {
            let pendingUpdate = false;
            const viewportHandler = () => {
                if (pendingUpdate) return;
                pendingUpdate = true;

                requestAnimationFrame(() => {
                    pendingUpdate = false;
                    const height = w.visualViewport?.height;
                    if (height) {
                        this.setVh(height);
                    }
                });
            };
            // w.visualViewport.addEventListener('scroll', viewportHandler);
            w.visualViewport.addEventListener('resize', viewportHandler);
            getVirtualKeyboard()?.addEventListener('geometrychange', viewportHandler);

            if (AppManager.shared.getOS() === 'iOS' && !AppManager.shared.isNative) {
                // Safari only resizes the visual viewport about half a second after the keyboard closed. The keyboard closes
                // when no field has the focus, so do not wait for that
                document.addEventListener('focusout', () => {
                    requestAnimationFrame(() => {
                        if (!opensKeyboard(document.activeElement)) {
                            this.setCoveredHeight(0);
                            this.onPageHeightChange(document.documentElement.clientHeight);
                        }
                    });
                });
                document.addEventListener('mousedown', event => this.moveTappedField(event.target));
                // In the capture phase, so the field is back before other listeners can measure it
                document.addEventListener('focus', (event) => {
                    this.restoreTappedField();
                    this.hideFocusedField(event.target);
                }, { capture: true });
                document.addEventListener('focusin', (event) => {
                    // The keyboard is still open when a field gets the focus right after another one lost it
                    if (opensKeyboard(event.target)) {
                        viewportHandler();
                    }
                });
            }

            // on iPad resize is not called so we cannot reliably calculate the keyboard height
            // const resizeObserver = new ResizeObserver(viewportHandler);
            // resizeObserver.observe(document.body);
        } else {
            // We listen to the resize event
            window.addEventListener(
                'resize',
                () => {
                    // We execute the same script as before
                    this.setVh(window.innerHeight ?? document.body.clientHeight);
                },
                { passive: true } as EventListenerOptions,
            );

            // We listen to the resize event
            window.addEventListener(
                'focus',
                () => {
                    // We execute the same script as before
                    this.setVh(window.innerHeight ?? document.body.clientHeight);
                },
                { passive: true } as EventListenerOptions,
            );
        }

        if (modern) {
            // Disable scrolling the body
            // + force overflow contain on browsers that doen't support the property

            // on iOS, when the keyboard is visible, and when the user already scrolled to the bottom of the scroll views
            // the user can scroll further to scroll on the body, even if overflow is hidden. To prevent this
            // we correct the scroll position
            window.addEventListener('scroll', () => {
                // Disalbe scrolling the body
                requestAnimationFrame(() => {
                    if (document.documentElement.scrollTop > 0) {
                        document.documentElement.scrollTop = 0;
                    }

                    // Fixes an iOS bug where documentElement is not scrolled, but body is
                    if (document.body.scrollTop > 0) {
                        document.body.scrollTop = 0;
                    }
                });
            }, { passive: true });

            if (AppManager.shared.getOS() === 'iOS') {
                let clickedElement: HTMLElement | null = null;

                document.body.addEventListener('touchstart', (event) => {
                    if (!event.target) {
                        clickedElement = null;
                        return;
                    }
                    const scrollElement = this.getScrollElement(event.target as HTMLElement);

                    if (scrollElement === document.documentElement || scrollElement.tagName !== 'MAIN') {
                        clickedElement = null;
                        return;
                    }

                    clickedElement = scrollElement;
                    // The extra pixel below has to be there at once (STToolbar animates the padding)
                    scrollElement.style.transition = 'none';
                    // Show bottom scroll if we are idle at the bottom

                    if (scrollElement.scrollTop == 0 && scrollElement.scrollHeight > scrollElement.clientHeight) {
                        let paddingTop = parseInt(window.getComputedStyle(scrollElement, null).getPropertyValue('padding-top'));
                        paddingTop = isNaN(paddingTop) ? 0 : paddingTop;

                        scrollElement.style.paddingTop = `${paddingTop + 1}px`;
                        scrollElement.scrollTop = 1;
                    } else if (scrollElement.scrollTop == scrollElement.scrollHeight - scrollElement.clientHeight) {
                        let paddingBottom = parseInt(window.getComputedStyle(scrollElement, null).getPropertyValue('padding-bottom'));
                        paddingBottom = isNaN(paddingBottom) ? 0 : paddingBottom;

                        const scrollPosition = scrollElement.scrollTop;
                        scrollElement.style.paddingBottom = `${paddingBottom + 1}px`;

                        // Prevent the browser from keepign the scroll position at the bottom.
                        // We need 1 pixel outside the scroll view, so the browser thinks it can scroll in this view,
                        // so we can prevent that the browser will scroll a different view than this one
                        scrollElement.scrollTop = scrollPosition;
                    }
                }, { passive: true });

                document.body.addEventListener('touchend', (event) => {
                    // Scrollby fixes it on iOS
                    // setTimeout(() => {
                    //     requestAnimationFrame(() => {
                    //         window.scrollBy({
                    //             top: -1000
                    //         })
                    //     });
                    // }, 200)

                    if (!clickedElement) {
                        // Force scroll back to top
                        document.body.scrollTop = 0; // window.scrollTo doesn't work on iOS (not always)
                        return;
                    }

                    clickedElement.style.paddingTop = '';
                    clickedElement.style.paddingBottom = '';

                    if (clickedElement.scrollTop == 1) {
                        clickedElement.scrollTop = 0;
                    }
                    // Reading scrollTop applied the padding without a transition
                    clickedElement.style.transition = '';

                    // Force scroll back to top
                    document.body.scrollTop = 0; // window.scrollTo doesn't work on iOS (not always)

                    clickedElement = null;
                }, { passive: true });
            }
        } else {
            document.body.addEventListener('touchstart', () => { }, { passive: true });
        }
    }

    static setVh(viewportHeight: number) {
        const vh = Math.floor(viewportHeight) / 100;
        if (!this.currentVh || vh.toFixed(2) != this.currentVh.toFixed(2)) {
            this.currentVh = vh;

            if (!this.supportsDvh) {
                document.documentElement.style.setProperty('--vh', `${vh.toFixed(2)}px`);
            }
        }

        if (getVirtualKeyboard()) {
            this.setOverlaidKeyboardHeight();
            return;
        }

        // Calculate bottom padding
        // In modern mode, the body does not scroll: the keyboard covers the part of the page that is not in the visual viewport
        if (AppManager.shared.getOS() === 'iOS') {
            if (window.visualViewport && this.modern) {
                // The height of the page. It only changes when Safari itself makes room for the keyboard (27.3 and later).
                // Not innerHeight: it is wrong for a few frames while the keyboard opens, because Safari scrolls the window
                const pageHeight = document.documentElement.clientHeight;
                this.setCoveredHeight(Math.max(0, pageHeight - window.visualViewport.height));
            }
        }

        this.onPageHeightChange(viewportHeight);
    }

    /** iOS: the part at the bottom of the page that is not visible. That is the keyboard, or a small bar of the browser. */
    private static setCoveredHeight(height: number) {
        const style = document.documentElement.style;
        const isKeyboard = height > 200;
        style.setProperty('--keyboard-height', isKeyboard ? `${height.toFixed(2)}px` : '0px');
        style.setProperty('--bottom-padding', isKeyboard ? '0px' : `${height.toFixed(2)}px`);
        style.setProperty('--keyboard-open', isKeyboard ? '1' : '0');
        style.setProperty('--keyboard-closed', isKeyboard ? '0' : '1');
    }

    /**
     * Safari scrolls the whole page to a field that gets the focus and would end up behind the keyboard, so the view jumps
     * when we scroll back. We scroll to the field ourselves (keepFocusVisible). Two things prevent it, and both are needed:
     * - Older versions (18) read the place of the field between mousedown and focus. moveTappedField puts it at the top of the
     *   page in between, which is never drawn.
     * - Newer versions (27) read the place later, but do not scroll to a field that is transparent in the first frame after
     *   the focus (hideFocusedField). Older versions do not either, unless that frame is late.
     */
    private static tappedField: HTMLElement | null = null;

    private static moveTappedField(field: EventTarget | null) {
        if (!isTextField(field) || field === document.activeElement) {
            return;
        }
        this.restoreTappedField();
        this.tappedField = field;
        field.style.transform = `translateY(${-field.getBoundingClientRect().top}px)`;
        // When the field does not get the focus
        setTimeout(() => this.restoreTappedField(), 0);
    }

    private static restoreTappedField() {
        if (this.tappedField) {
            this.tappedField.style.transform = '';
            this.tappedField = null;
        }
    }

    private static hideFocusedField(field: EventTarget | null) {
        if (!isTextField(field)) {
            return;
        }
        field.style.opacity = '0';
        // The first callback still runs before the frame is drawn
        requestAnimationFrame(() => requestAnimationFrame(() => {
            field.style.opacity = '';
        }));
    }

    /**
     * Makes Android browsers shorten the page when the keyboard opens, so everything at the bottom stays above it.
     * Safari 27.3 and later can do the same, but cuts off the page in one step and only gives the room back long after the
     * keyboard closed. On iOS, --keyboard-height moves the toolbar together with the keyboard instead.
     */
    private static resizePageForKeyboard() {
        const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
        if (meta && !meta.content.includes('interactive-widget')) {
            meta.content += ',interactive-widget=resizes-content';
        }
    }

    /**
     * The keyboard lies over the page (overlaysContent: the native app on Android, and Chromium on other tablets). env(keyboard-inset-height) in body.scss is
     * only the keyboard, but Chrome also shrinks the visual viewport by its autofill bar above the keyboard. While the
     * keyboard is open, views pad both, with the same rule as bottom sheets.
     */
    static setOverlaidKeyboardHeight() {
        const keyboardHeight = getOverlaidKeyboardHeight();
        if (keyboardHeight <= 0) {
            this.onPageHeightChange(window.innerHeight);
            // No keyboard: a scrollbar or pinch zoom (desktop) also makes the visual viewport smaller
            document.documentElement.style.removeProperty('--keyboard-height');
            document.documentElement.style.setProperty('--keyboard-open', '0');
            return;
        }
        // Without dvh, --vh already follows the visual viewport, so views end above the autofill bar
        const visual = this.supportsDvh ? (window.visualViewport ?? null) : null;
        const { bottom } = getKeyboardViewport(window.innerHeight, visual, keyboardHeight);
        this.setKeyboardHeight(bottom);
    }

    /** Call this when the keyboard opens over the page, in a native app. */
    static setKeyboardHeight(height: number) {
        document.documentElement.style.setProperty('--keyboard-height', `${height}px`);
        document.documentElement.style.setProperty('--keyboard-open', height > 0 ? '1' : '0');

        this.keepFocusVisible(window.innerHeight - height);
        if (height === 0) {
            // The height of the page can be different the next time the keyboard opens: the user can turn the phone
            this.visibleBottom = null;
        }
    }

    /** The browser itself makes room for the keyboard. */
    private static onPageHeightChange(height: number) {
        // Not on desktop, where a zoom or a smaller window does the same
        if (AppManager.shared.getOS() === 'iOS' || AppManager.shared.getOS() === 'android') {
            this.keepFocusVisible(height);
        }
    }

    /**
     * Scrolls to the field with the focus when less of the page is visible, because the keyboard opened over the page or
     * the browser made the page shorter for it. Browsers do not always do that, and there was no room to scroll before.
     */
    private static keepFocusVisible(visibleBottom: number) {
        const before = this.visibleBottom ?? window.innerHeight;
        this.visibleBottom = visibleBottom;

        // Bottom sheets animate to the keyboard, and scroll to the field themselves
        if (visibleBottom < before && !document.activeElement?.closest('.bottom-sheet')) {
            this.scrollFocusIntoView();
        }
    }

    static scrollFocusIntoView() {
        const focused = document.activeElement;
        if (!(focused instanceof HTMLElement) || focused.tagName === 'BUTTON') {
            return;
        }
        if (!focused.isContentEditable) {
            this.scrollFieldIntoView(focused).catch(console.error);
            return;
        }

        // A text editor can be longer than the screen, so scroll to the caret
        const selection = document.getSelection();
        if (!selection?.focusNode || !focused.contains(selection.focusNode)) {
            return;
        }
        const { focusNode, focusOffset } = selection;
        const caret = document.createRange();
        caret.setStart(focusNode, focusOffset);
        if (caret.getBoundingClientRect().height === 0) {
            // No text to measure, such as on an empty line or next to an image
            caret.selectNode(focusNode.childNodes[focusOffset] ?? focusNode.childNodes[focusOffset - 1] ?? focusNode);
        }
        const rect = caret.getBoundingClientRect();

        // A bar can stick over the last visible lines
        const room = parseInt(window.getComputedStyle(focused).scrollMarginBottom) || 0;
        this.scrollIntoView(focused, 'center', true, new DOMRect(rect.x, rect.y, rect.width, rect.height + room)).catch(console.error);
    }

    private static async scrollFieldIntoView(field: HTMLElement) {
        const scrollElement = this.getScrollElement(field.parentElement ?? field);
        let touched = false;
        const onTouch = () => {
            touched = true;
        };
        document.addEventListener('touchstart', onTouch, { passive: true });
        const scrolling = this.scrollIntoView(field, 'center');
        const index = this.scrollingIndexes.get(scrollElement);
        await scrolling;
        document.removeEventListener('touchstart', onTouch);

        // Chrome on Android sometimes scrolls a bit to the field itself, which stops our animation halfway. Leave it when
        // the user scrolled, or when something else scrolls now.
        if (AppManager.shared.getOS() === 'android' && !touched && field === document.activeElement && index === this.scrollingIndexes.get(scrollElement)) {
            await this.scrollIntoView(field, 'center');
        }
    }

    static getBottomPadding() {
        if (window.visualViewport && this.modern) {
            const bodyHeight = window.innerHeight ?? document.body.clientHeight;
            const bottomPadding = bodyHeight - window.visualViewport.height;

            return Math.round(bottomPadding);
        }
        return 0;
    }

    /** The part at the bottom of a scrolling element where content is not visible: its padding, a toolbar over it or the keyboard. */
    static getCoveredBottom(scrollElement: HTMLElement): number {
        const style = window.getComputedStyle(scrollElement, null);
        return Math.max(parseInt(style.paddingBottom) || 0, parseInt(style.scrollPaddingBottom) || 0);
    }

    /**
     * Resolves when the scroll animation finished (or was skipped or interrupted). Pass `elRect` to scroll to a part of the
     * element, such as the caret.
     */
    static async scrollIntoView(element: HTMLElement, align: 'top' | 'bottom' | 'center' = 'bottom', skipIfAlreadyVisible = true, elRect = element.getBoundingClientRect()): Promise<void> {
        // default scrollIntoView is broken on Safari and sometimes causes the scrollview to scroll too far and get stuck
        // From the parent on: a textarea scrolls its own text
        const scrollElement = ViewportHelper.getScrollElement(element.parentElement ?? element);
        const scrollRect = scrollElement.getBoundingClientRect();

        let topPadding = parseInt(window.getComputedStyle(scrollElement, null).getPropertyValue('padding-top'));
        if (isNaN(topPadding)) {
            topPadding = 25;
        }
        let elTopPadding = 0;// parseInt(window.getComputedStyle(element, null).getPropertyValue('padding-top'));
        if (isNaN(elTopPadding)) {
            elTopPadding = 0;
        }

        const bottomPadding = this.getCoveredBottom(scrollElement);
        let elBottomPadding = 0;// parseInt(window.getComputedStyle(element, null).getPropertyValue('padding-bottom'));
        if (isNaN(elBottomPadding)) {
            elBottomPadding = 0;
        }

        let scrollPosition = elRect.bottom - scrollRect.top - scrollElement.clientHeight + scrollElement.scrollTop;

        // Check if already in view

        if (skipIfAlreadyVisible) {
            const requiredPadding = 20; // Element should be within this margin to be counted visible

            // Check top and right
            const top = elRect.top - scrollRect.top - requiredPadding - topPadding - elTopPadding;
            const bottom = scrollRect.bottom - elRect.bottom - requiredPadding - bottomPadding - elBottomPadding;

            if ((top > 0 && bottom > 0) || (top <= 0 && bottom <= 0)) {
                // Fully visible or height of element is larger than scrollElement and visible
                return;
            }
        }

        if (align === 'center' && elRect.height > scrollElement.clientHeight - topPadding - bottomPadding) {
            align = 'top';
        }

        if (align === 'top' || align === 'center') {
            scrollPosition = elRect.top - scrollRect.top + scrollElement.scrollTop;

            if (align === 'center') {
                scrollPosition -= ((scrollElement.clientHeight - bottomPadding - topPadding) / 2) - ((elRect.height - elTopPadding - elBottomPadding) / 2);
            }

            scrollPosition -= Math.max(0, topPadding - elTopPadding);
        } else {
            scrollPosition += Math.max(0, bottomPadding - elBottomPadding);
        }

        scrollPosition = Math.max(0, Math.min(scrollPosition, scrollElement.scrollHeight - scrollElement.clientHeight));

        const exponential = function (x: number): number {
            return x === 1 ? 1 : 1 - Math.pow(1.5, -20 * x);
        };

        await ViewportHelper.scrollTo(scrollElement, scrollPosition, Math.min(600, Math.max(300, Math.abs(element.scrollTop - scrollPosition) / 2)), exponential);
    }

    static scrollXIntoView(element: HTMLElement, align: 'left' | 'right' | 'center' = 'left', skipIfAlreadyVisible = true) {
        const scrollElement = ViewportHelper.getScrollXElement(element);
        const elRect = element.getBoundingClientRect();
        const scrollRect = scrollElement.getBoundingClientRect();

        if (skipIfAlreadyVisible) {
            const requiredPadding = 20; // Element should be within this margin to be counted visible

            // Check left and right
            const left = elRect.left - scrollRect.left - requiredPadding;
            const right = scrollRect.right - elRect.right - requiredPadding;

            if ((left > 0 && right > 0) || (left <= 0 && right <= 0)) {
                // Fully visible or width of element is larger than scrollElement and visible
                return;
            }
        }

        // Default: align right (equivalent to 'bottom' in vertical)
        let scrollPosition = elRect.right - scrollRect.left - scrollElement.clientWidth + scrollElement.scrollLeft;

        if (align === 'center' && element.clientWidth > scrollElement.clientWidth) {
            align = 'left';
        }

        if (align === 'left' || align === 'center') {
            scrollPosition = elRect.left - scrollRect.left + scrollElement.scrollLeft;

            let leftPadding = parseInt(window.getComputedStyle(scrollElement, null).getPropertyValue('padding-left'));
            if (isNaN(leftPadding)) {
                leftPadding = 25;
            }
            let elLeftPadding = parseInt(window.getComputedStyle(element, null).getPropertyValue('padding-left'));
            if (isNaN(elLeftPadding)) {
                elLeftPadding = 0;
            }

            if (align === 'center') {
                let rightPadding = parseInt(window.getComputedStyle(scrollElement, null).getPropertyValue('padding-right'));
                if (isNaN(rightPadding)) {
                    rightPadding = 25;
                }
                let elRightPadding = parseInt(window.getComputedStyle(element, null).getPropertyValue('padding-right'));
                if (isNaN(elRightPadding)) {
                    elRightPadding = 0;
                }

                scrollPosition -= ((scrollElement.clientWidth - rightPadding - leftPadding) / 2) - ((element.clientWidth - elLeftPadding - elRightPadding) / 2);
            }

            scrollPosition -= Math.max(0, leftPadding - elLeftPadding);
        } else {
            let rightPadding = parseInt(window.getComputedStyle(scrollElement, null).getPropertyValue('padding-right'));
            if (isNaN(rightPadding)) {
                rightPadding = 25;
            }
            let elRightPadding = parseInt(window.getComputedStyle(element, null).getPropertyValue('padding-right'));
            if (isNaN(elRightPadding)) {
                elRightPadding = 0;
            }

            scrollPosition += Math.max(0, rightPadding - elRightPadding);
        }

        scrollPosition = Math.max(0, Math.min(scrollPosition, scrollElement.scrollWidth - scrollElement.clientWidth));

        const exponential = function (x: number): number {
            return x === 1 ? 1 : 1 - Math.pow(1.5, -20 * x);
        };

        ViewportHelper.scrollXTo(scrollElement, scrollPosition, Math.min(600, Math.max(300, Math.abs(element.scrollLeft - scrollPosition) / 2)), exponential);
    }

    // Helper to cancel scroll animations if multiple are pending (only the last survives)
    static scrollingIndexes: WeakMap<HTMLElement, number> = new WeakMap();

    private static increaseIndex(element: HTMLElement) {
        const i = (this.scrollingIndexes.get(element) ?? 0) + 1;
        this.scrollingIndexes.set(element, i);
        return i;
    }

    private static shouldStopScrolling(element: HTMLElement, index: number) {
        return (this.scrollingIndexes.get(element) ?? 0) !== index;
    }

    /**
     * Smooth scroll polyfill for Safari
     */
    static scrollTo(element: HTMLElement, endPosition: number, duration: number, easingFunction: (t: number) => number): Promise<void> {
        const index = this.increaseIndex(element);
        let resolve!: () => void;
        const finished = new Promise<void>((r) => {
            resolve = r;
        });
        let start: number;
        let previousTimeStamp: number;

        const startPosition = element.scrollTop;

        let previousPosition = element.scrollTop;

        element.style.willChange = 'scroll-position';
        (element.style as any).webkitOverflowScrolling = 'auto';
        // element.style.overflow = 'hidden';

        // animate scrollTop of element to zero
        const step = (timestamp: number) => {
            if (this.shouldStopScrolling(element, index)) {
                resolve();
                return;
            }

            if (start === undefined) {
                start = timestamp;
            }
            const elapsed = timestamp - start;

            if (element.scrollTop !== previousPosition && start !== timestamp) {
                // The user has scrolled the page: stop animation
                element.style.overflow = '';
                element.style.willChange = '';
                (element.style as any).webkitOverflowScrolling = '';
                resolve();
                return;
            }

            if (previousTimeStamp !== timestamp) {
                // Math.min() is used here to make sure the element stops at exactly 200px
                element.scrollTop = Math.round((startPosition - endPosition) * (1 - easingFunction(elapsed / duration)) + endPosition);
                element.style.overflow = '';
            }

            if (elapsed < duration) { // Stop the animation after 2 seconds
                previousTimeStamp = timestamp;
                previousPosition = element.scrollTop;
                window.requestAnimationFrame(step);
            } else {
                element.scrollTop = endPosition;
                element.style.overflow = '';
                element.style.willChange = '';
                (element.style as any).webkitOverflowScrolling = '';
                resolve();
            }
        };

        window.requestAnimationFrame(step);
        return finished;
    }

    /**
     * Smooth scroll polyfill for Safari
     */
    static scrollXTo(element: HTMLElement, endPosition: number, duration: number, easingFunction: (t: number) => number) {
        const index = this.increaseIndex(element);
        let start: number;
        let previousTimeStamp: number;

        const startPosition = element.scrollLeft;

        let previousPosition = element.scrollLeft;

        element.style.willChange = 'scroll-position';
        (element.style as any).webkitOverflowScrolling = 'auto';

        // animate scrollLeft of element to zero
        const step = (timestamp: number) => {
            if (this.shouldStopScrolling(element, index)) {
                return;
            }
            if (start === undefined) {
                start = timestamp;
            }
            const elapsed = timestamp - start;

            if (element.scrollLeft !== previousPosition && start !== timestamp) {
                // The user has scrolled the page: stop animation
                element.style.overflow = '';
                element.style.willChange = '';
                (element.style as any).webkitOverflowScrolling = '';
                return;
            }

            if (previousTimeStamp !== timestamp) {
                // Math.min() is used here to make sure the element stops at exactly 200px
                element.scrollLeft = Math.round((startPosition - endPosition) * (1 - easingFunction(elapsed / duration)) + endPosition);
                element.style.overflow = '';
            }

            if (elapsed < duration) { // Stop the animation after 2 seconds
                previousTimeStamp = timestamp;
                previousPosition = element.scrollLeft;
                window.requestAnimationFrame(step);
            } else {
                element.scrollLeft = endPosition;
                element.style.overflow = '';
                element.style.willChange = '';
                (element.style as any).webkitOverflowScrolling = '';
            }
        };

        window.requestAnimationFrame(step);
    }
}
