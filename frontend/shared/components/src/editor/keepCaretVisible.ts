import type { Editor } from '@tiptap/vue-3';
import { ViewportHelper } from '../ViewportHelper';

/**
 * Use as `handleScrollToSelection` of an editor. Keeps the caret above the keyboard and the toolbar while typing:
 * ProseMirror only looks at the edge of the scrolling element, which runs on below both.
 */
export function keepCaretVisible(view: Editor['view']) {
    // An editor with a bar that sticks over its last lines sets a scroll-margin-bottom
    const margin = 5 + (parseInt(window.getComputedStyle(view.dom).scrollMarginBottom) || 0);
    const scrollElement = ViewportHelper.getScrollElement(view.dom);
    const visibleBottom = scrollElement.getBoundingClientRect().bottom - ViewportHelper.getCoveredBottom(scrollElement) - margin;
    const caretBottom = view.coordsAtPos(view.state.selection.head).bottom;
    if (caretBottom > visibleBottom) {
        scrollElement.scrollTop += caretBottom - visibleBottom;
    }
    // ProseMirror still does the other directions
    return false;
}
