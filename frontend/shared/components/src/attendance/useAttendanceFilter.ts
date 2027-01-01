import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { filterSheetWidth } from '#filters/components/useEditFilterInGroup.ts';
import { DateFilterBuilder } from '#filters/DateUIFilter.ts';
import type { GroupUIFilter } from '#filters/GroupUIFilter.ts';
import { GroupUIFilterBuilder } from '#filters/GroupUIFilter.ts';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '#filters/MultipleChoiceUIFilter.ts';
import { useRegistrationPeriodsRelationFetcher } from '#filters/relation-fetchers/useRegistrationPeriodsRelationFetcher.ts';
import { RelationFilterBuilder } from '#filters/RelationUIFilter.ts';
import { StringFilterBuilder } from '#filters/StringUIFilter.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { getEventTypes } from '@stamhoofd/structures/helpers/getEventTypes.js';
import { reactive } from 'vue';

/** Filters the events of which an administrator sees the attendance. Starts with the current period. */
export function useAttendanceFilter() {
    const organization = useOrganization();
    const platform = usePlatform();
    const { presentPositionableSheet } = usePositionableSheet();

    const eventTypes = getEventTypes({ platform: platform.value, organization: organization.value });
    const periodBuilder = new RelationFilterBuilder<string>({ name: $t('%7Z'), icon: 'date-range', key: 'periodId', relationFetcher: useRegistrationPeriodsRelationFetcher(), viewProperties: { searchEnabled: false } });
    const builder = new GroupUIFilterBuilder({
        builders: [
            periodBuilder,
            new StringFilterBuilder({ name: $t('%1Os'), icon: 'text-style', key: 'name' }),
            new MultipleChoiceFilterBuilder({
                name: $t('%Ay'),
                icon: 'event',
                allowCreation: eventTypes.length > 1,
                options: eventTypes.map(type => new MultipleChoiceUIFilterOption(type.name, type.id)),
                wrapper: { typeId: { $in: FilterWrapperMarker } },
            }),
            new DateFilterBuilder({ name: $t('%1Of'), icon: 'calendar', key: 'startDate' }),
            new DateFilterBuilder({ name: $t('%1P8'), icon: 'calendar', key: 'endDate' }),
        ],
    });
    const filter = reactive(createDefaultFilter() as object) as GroupUIFilter;

    /** The current period, also for a member who left: the pill shows it, and removing it shows everything. */
    function createDefaultFilter() {
        const filter = builder.create() as GroupUIFilter;
        const period = organization.value?.period.period;
        const periodFilter = period ? periodBuilder.fromFilter({ periodId: { $: '$rel', name: period.name, value: period.id } }) : null;
        if (periodFilter) {
            filter.filters = [periodFilter];
        }
        return filter;
    }

    // The active filters are always visible, also on a phone, so the button opens the list of filters to add
    async function addFilter(event: MouseEvent) {
        await presentPositionableSheet(event, {
            components: [new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('#filters/UIFilterSheetRootView.vue'), { filter, closeWhenApplied: true }),
            })],
        }, { width: filterSheetWidth });
    }

    return { filter, addFilter };
}
