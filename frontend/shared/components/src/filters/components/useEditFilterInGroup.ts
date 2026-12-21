import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import type { VNode } from 'vue';
import { nextTick, shallowRef, toRaw } from 'vue';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { GroupUIFilter } from '../GroupUIFilter';
import { createFilterEditHandlers, removeFilterIfEmpty } from '../GroupUIFilterEditing';
import type { UIFilter } from '../UIFilter';
import { hasOperatorChoice } from '../UIFilter';
import { UnknownUIFilter } from '../UnknownUIFilter';

/** Width of the compact filter sheet, the same as next to the filter button of a table. */
export const filterSheetWidth = 270;

/** The popover with the conditions of a relation or filter group is as wide as its content. This keeps it on screen up to this width. */
const groupPopoverWidth = 480;

type OpenPill = { filter: UIFilter; segment: FilterPillSegment };

/**
 * Edits a filter of a relation or filter group from its pill, below the clicked part:
 * - the operator of a relation pill opens the choice between “Heeft” and “Heeft geen”, of a filter group pill between “en” and “of”;
 * - the rest of a relation or filter group pill opens the popover with its conditions;
 * - the operator of another filter opens the list of its operators;
 * - the value opens the editor of the filter in the compact filter sheet, without a back arrow.
 *
 * `openSegment` returns the part of a pill whose popover is open, for the `open` prop of the pill.
 * `presentGroupPopover` and `presentModeSheet` open the popover and the en/of choice of a filter group directly,
 * such as for the filter group pill of a table with “of”. `presentAddFilter` opens the filters below + Filter of a
 * relation or filter group.
 */
export function useEditFilterInGroup() {
    const { presentPositionableSheet } = usePositionableSheet();
    const open = shallowRef<OpenPill | null>(null);

    function openSegment(filter: UIFilter): FilterPillSegment | null {
        return open.value && toRaw(open.value.filter) === toRaw(filter) ? open.value.segment : null;
    }

    /**
     * Shows `component` below the clicked part of a pill, which stays open until the popover closes.
     * Without a width, the popover gets the default width of a positionable sheet.
     */
    async function presentForPill(filter: UIFilter, segment: FilterPillSegment, event: MouseEvent, component: ComponentWithProperties, width?: number) {
        const opened: OpenPill = { filter, segment };
        // The navigation framework has no dismiss callback, so the vnode hook of the presented component tells when it is gone.
        // Another pill can open before this popover is gone, so only reset the pill of this popover.
        component.properties.onVnodeUnmounted = () => {
            if (open.value === opened) {
                open.value = null;
            }
        };
        const previous = open.value;
        open.value = opened;
        try {
            const presented = await presentPositionableSheet(event, { components: [component] }, width ? { width } : undefined);
            // Ignored while the previous popover is still loading
            if (!presented && open.value === opened) {
                open.value = previous;
            }
        } catch (error) {
            if (open.value === opened) {
                open.value = null;
            }
            throw error;
        }
    }

    /** The popover with the conditions of a relation or filter group. `closeHandler` is called when it closes. */
    async function presentGroupPopover(filter: GroupUIFilter, segment: FilterPillSegment, event: MouseEvent, closeHandler: (() => void) | null = null) {
        await presentForPill(filter, segment, event, AsyncComponent(() => import('./UIFilterGroupPopover.vue'), { filter, closeHandler }), groupPopoverWidth);
    }

    /** The choice between “en” and “of” of a filter group. */
    async function presentModeSheet(filter: GroupUIFilter, event: MouseEvent) {
        await presentForPill(filter, 'operator', event, new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('../FilterGroupModeSheetView.vue'), { filter }),
        }), filterSheetWidth);
    }

    /**
     * The compact filter sheet below + Filter of a relation or filter group, on top of its conditions. A chosen filter is
     * one more condition of `group`. Toepassen closes the sheet, and a choice filter applies every tick right away and
     * stays open until Escape. Once the sheet is gone, the focus goes back to + Filter.
     */
    async function presentAddFilter(group: GroupUIFilter, event: MouseEvent) {
        const button = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
        const sheet = new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('../UIFilterSheetRootView.vue'), { filter: group, nested: true }),
        });
        sheet.properties.onVnodeUnmounted = (vnode: VNode) => {
            // The sheet stays in the page while it animates out, and its menu can still move the focus inside it on the next tick
            const closing = vnode.el instanceof Element ? (vnode.el.closest('.positionable-sheet') ?? vnode.el) : null;
            nextTick(() => {
                // Unless a click outside the sheet closed it and moved the focus elsewhere
                const focused = document.activeElement;
                if (button?.isConnected && (!focused || focused === document.body || closing?.contains(focused))) {
                    button.focus({ preventScroll: true });
                }
            }).catch(console.error);
        };
        await presentPositionableSheet(event, { components: [sheet] }, { width: filterSheetWidth });
    }

    async function editFilterInGroup(group: GroupUIFilter, filter: UIFilter, segment: FilterPillSegment, event: MouseEvent) {
        // A filter that no builder can read can only be removed
        if (filter instanceof UnknownUIFilter) {
            return;
        }

        if (filter instanceof GroupUIFilter) {
            if (segment === 'operator' && filter.builder.isRelation) {
                await presentForPill(filter, segment, event, new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('../RelationOperatorSheetView.vue'), { filter }),
                }), filterSheetWidth);
                return;
            }
            if (segment === 'operator') {
                await presentModeSheet(filter, event);
                return;
            }
            await presentGroupPopover(filter, segment, event, () => removeFilterIfEmpty(group, filter));
            return;
        }

        const handlers = createFilterEditHandlers(group, filter, { followMode: true });
        const sheetEditor = filter.getSheetComponent(handlers);
        if (!sheetEditor) {
            return;
        }

        const root = segment === 'operator' && hasOperatorChoice(filter)
            ? AsyncComponent(() => import('../UIFilterOperatorSheetView.vue'), { filter, ...handlers })
            : sheetEditor;
        await presentForPill(filter, segment, event, new ComponentWithProperties(NavigationController, { root }), filterSheetWidth);
    }

    return { editFilterInGroup, openSegment, presentAddFilter, presentForPill, presentGroupPopover, presentModeSheet };
}
