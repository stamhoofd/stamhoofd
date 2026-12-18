import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker, WebshopStatus, getWebshopStatusName } from '@stamhoofd/structures';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterMode, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { useGetOrganizationUIFilterBuilders } from './organizations';

export function useGetWebshopUIFilterBuilders() {
    const { getOrganizationUIFilterBuilderGroups } = useGetOrganizationUIFilterBuilders({ onlyBaseFilters: true });
    const getWebshopUIFilterBuilders = (): UIFilterBuilders => {
        const builders: UIFilterBuilders = [
            new StringFilterBuilder({
                name: $t('%1Os'),
                icon: 'text-style',
                key: 'name',
            }),

            new MultipleChoiceFilterBuilder({
                name: $t('%1JM'),
                icon: 'flag',
                multipleChoiceConfiguration: {
                    isSubjectPlural: false,
                    mode: MultipleChoiceUIFilterMode.Or,
                    showOptionSelectAll: false,
                },
                options: [
                    new MultipleChoiceUIFilterOption(getWebshopStatusName(WebshopStatus.Open), WebshopStatus.Open),
                    new MultipleChoiceUIFilterOption(getWebshopStatusName(WebshopStatus.Closed), WebshopStatus.Closed),
                    new MultipleChoiceUIFilterOption(getWebshopStatusName(WebshopStatus.Archived), WebshopStatus.Archived),
                ],
                wrapper: {
                    status: { $in: FilterWrapperMarker },
                },
                additionalUnwrappers: [{
                    status: FilterWrapperMarker,
                }],
            }),

            new GroupUIFilterBuilder({
                name: $t('%1PI'),
                icon: 'links',
                builderGroups: getOrganizationUIFilterBuilderGroups(),
                wrapper: {
                    organization: {
                        $elemMatch: FilterWrapperMarker,
                    },
                },
            }),
        ];

        // ModernTableView uses filterBuilders[0].fromFilter(defaultFilter) to restore state.
        // The root group also reads the $or the defaultFilter uses for the status.
        const root = new GroupUIFilterBuilder({ icon: 'category', builders });
        return [root, ...root.builders];
    };

    return { getWebshopUIFilterBuilders };
}
