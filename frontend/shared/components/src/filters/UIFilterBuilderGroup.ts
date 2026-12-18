import type { UIFilterBuilder } from './UIFilter';

/**
 * Filters that belong together in the list of filters, such as the contact details of a member.
 * A list of filters is an ordered list of these groups, shown in that order. GroupUIFilterBuilder.fromFilter
 * tries the builders in the same order.
 */
export type UIFilterBuilderGroup = {
    /**
     * Already translated. A group without a title is only separated from the group before it.
     */
    title?: string;
    builders: UIFilterBuilder[];
};
