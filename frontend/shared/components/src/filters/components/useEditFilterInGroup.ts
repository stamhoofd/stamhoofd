import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { GroupUIFilter } from '../GroupUIFilter';
import { createFilterEditHandlers, removeFilterFromGroup } from '../GroupUIFilterEditing';
import type { UIFilter } from '../UIFilter';
import { UnknownUIFilter } from '../UnknownUIFilter';

/** Width of the compact filter sheet, the same as next to the filter button of a table. */
export const filterSheetWidth = 270;

/** The popover with the conditions of a relation or filter group is as wide as its content. This keeps it on screen up to this width. */
const groupPopoverWidth = 480;

/**
 * Edits a filter of a relation or filter group from its pill, below the clicked part:
 * - the name of a relation pill switches between “Heeft” and “Heeft geen”;
 * - a relation or filter group opens the popover with its conditions;
 * - another filter opens its editor in the compact filter sheet.
 */
export function useEditFilterInGroup() {
    const { presentPositionableSheet } = usePositionableSheet();

    return async function editFilterInGroup(group: GroupUIFilter, filter: UIFilter, segment: FilterPillSegment, event: MouseEvent) {
        // A filter that no builder can read can only be removed
        if (filter instanceof UnknownUIFilter) {
            return;
        }

        if (filter instanceof GroupUIFilter) {
            if (segment === 'name' && filter.builder.isRelation) {
                filter.isInverted = !filter.isInverted;
                return;
            }
            await presentPositionableSheet(event, {
                components: [
                    AsyncComponent(() => import('./UIFilterGroupPopover.vue'), {
                        filter,
                        deleteHandler: () => removeFilterFromGroup(group, filter),
                    }),
                ],
            }, { width: groupPopoverWidth });
            return;
        }

        const handlers = createFilterEditHandlers(group, filter, { followMode: true });
        const editor = filter.getSheetComponent(handlers) ?? AsyncComponent(() => import('../UIFilterEditor.vue'), { filter, ...handlers });
        await presentPositionableSheet(event, {
            components: [
                new ComponentWithProperties(NavigationController, { root: editor }),
            ],
        }, { width: filterSheetWidth });
    };
}
