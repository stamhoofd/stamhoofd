/**
 * The keyboard in a list of tabs: the arrow keys, Home and End choose another tab and move the focus to it. Only the
 * selected tab is a tab stop, so give the other ones a `tabindex` of -1.
 */
export function useTabKeyboard({ getCount, getTab, select }: {
    getCount: () => number;
    /** The element of a tab, in the order of the page. */
    getTab: (index: number) => HTMLElement | undefined;
    select: (index: number) => void;
}) {
    return function onKeydown(event: KeyboardEvent, index: number) {
        // Leave shortcuts such as Alt + arrow left (back) to the browser
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
            return;
        }
        const count = getCount();
        let next: number;
        switch (event.key) {
            case 'ArrowLeft':
                next = (index - 1 + count) % count;
                break;
            case 'ArrowRight':
                next = (index + 1) % count;
                break;
            case 'Home':
                next = 0;
                break;
            case 'End':
                next = count - 1;
                break;
            default:
                return;
        }
        event.preventDefault();
        getTab(next)?.focus();
        select(next);
    };
}
