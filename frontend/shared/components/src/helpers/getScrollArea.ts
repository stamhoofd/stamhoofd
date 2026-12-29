/**
 * The closest element around this one that scrolls its content. Null when there is none, e.g. while a view is hidden and not
 * part of the page: ViewportHelper.getScrollElement returns the document then, which has other sizes.
 */
export function getScrollArea(element: HTMLElement): HTMLElement | null {
    let parent = element.parentElement;
    while (parent && !['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) {
        parent = parent.parentElement;
    }
    return parent;
}
