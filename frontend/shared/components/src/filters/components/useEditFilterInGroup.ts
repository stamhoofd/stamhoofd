import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import { shallowRef, toRaw } from 'vue';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { GroupUIFilter } from '../GroupUIFilter';
import { createFilterEditHandlers, removeFilterFromGroup } from '../GroupUIFilterEditing';
import type { UIFilter } from '../UIFilter';
import { getOperatorChoices } from '../UIFilter';
import { UnknownUIFilter } from '../UnknownUIFilter';

/** Width of the compact filter sheet, the same as next to the filter button of a table. */
export const filterSheetWidth = 270;

/** The popover with the conditions of a relation or filter group is as wide as its content. This keeps it on screen up to this width. */
const groupPopoverWidth = 480;

type OpenPill = { filter: UIFilter; segment: FilterPillSegment };

/**
 * Edits a filter of a relation or filter group from its pill, below the clicked part:
 * - the operator of a relation pill opens the choice between “Heeft” and “Heeft geen”;
 * - the rest of a relation or filter group pill opens the popover with its conditions;
 * - the operator of another filter opens the list of its operators;
 * - the name and the value open the editor of the filter in the compact filter sheet, without a back arrow.
 * A filter without a view in the compact filter sheet opens UIFilterEditor from every part.
 *
 * `openSegment` returns the part of a pill whose popover is open, for the `open` prop of the pill.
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
        open.value = opened;
        try {
            await presentPositionableSheet(event, { components: [component] }, width ? { width } : undefined);
        } catch (error) {
            if (open.value === opened) {
                open.value = null;
            }
            throw error;
        }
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
            await presentForPill(filter, segment, event, AsyncComponent(() => import('./UIFilterGroupPopover.vue'), {
                filter,
                deleteHandler: () => removeFilterFromGroup(group, filter),
            }), groupPopoverWidth);
            return;
        }

        const handlers = createFilterEditHandlers(group, filter, { followMode: true });
        const sheetEditor = filter.getSheetComponent(handlers);
        if (!sheetEditor) {
            const editor = AsyncComponent(() => import('../UIFilterEditor.vue'), { filter, ...handlers });
            await presentForPill(filter, segment, event, new ComponentWithProperties(NavigationController, { root: editor }));
            return;
        }

        const root = segment === 'operator' && getOperatorChoices(filter).length
            ? AsyncComponent(() => import('../UIFilterOperatorSheetView.vue'), { filter, ...handlers })
            : sheetEditor;
        await presentForPill(filter, segment, event, new ComponentWithProperties(NavigationController, { root }), filterSheetWidth);
    }

    return { editFilterInGroup, openSegment, presentForPill };
}
