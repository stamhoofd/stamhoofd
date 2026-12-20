import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { StamhoofdFilter, StamhoofdNotFilter, WrapperFilter } from '@stamhoofd/structures';
import { isEqualFilter } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { markRaw } from 'vue';

import type { StyledDescription, UIFilterBuilder, UIFilterSheetHandlers, UIFilterWrapper } from './UIFilter';
import { UIFilter, unwrapFilterForBuilder } from './UIFilter';
import type { UIFilterBuilderGroup } from './UIFilterBuilderGroup';
import { UnknownFilterBuilder, UnknownUIFilter } from './UnknownUIFilter';

export enum GroupUIFilterMode {
    Or = 'Or',
    And = 'And',
}

export class GroupUIFilter extends UIFilter<GroupUIFilterBuilder> {
    filters: UIFilter[] = [];
    mode: GroupUIFilterMode = GroupUIFilterMode.And;

    doBuild(): StamhoofdFilter | null {
        if (!this.filters.length) {
            return null;
        }

        const buildFilters = this.filters.map(b => b.build()).filter(f => f !== null) as StamhoofdFilter[];
        if (buildFilters.length === 0) {
            return null;
        }

        if (buildFilters.length === 1) {
            return buildFilters[0];
        }

        return {
            [this.mode === GroupUIFilterMode.And ? '$and' : '$or']: buildFilters,
        };
    }

    override build(): StamhoofdFilter | null {
        // A relation without conditions filters nothing, instead of "has any registration"
        if (this.builder.isRelation && this.doBuild() === null) {
            return null;
        }
        return super.build();
    }

    clone() {
        const c = super.clone() as GroupUIFilter;
        c.filters = this.filters.map(f => f.clone());
        c.mode = this.mode;
        return c;
    }

    /**
     * The same filter with fewer groups: without empty groups, a group with one condition as that condition, and a group
     * that combines like its parent merged into it. Only for reading a stored filter: edits by the user keep their groups.
     */
    flatten() {
        if (this.filters.length === 0) {
            return null;
        }

        let flattened = this.builder.isRelation ? this.filters.slice() : this.filters.map(f => f?.flatten()).filter(f => !!f);

        flattened = flattened.flatMap((f) => {
            if (f instanceof GroupUIFilter && f.mode === this.mode && !f.isInverted && !f.builder.isRelation) {
                return f.filters;
            }
            return f;
        });

        if (flattened.length === 0) {
            return null;
        }

        // A group “Niet” keeps its filter: without the group, the filter would lose its “niet”
        if (flattened.length === 1 && !this.isInverted && !this.builder.isRelation) {
            return flattened[0];
        }

        const clone = this.clone();
        clone.filters = flattened as UIFilter[];
        return clone;
    }

    /**
     * In the compact filter sheet, a new filter group (en/of) shows its list of conditions with + Filter, and a new
     * relation its filters. Both are saved once they have their first condition. The en/of of a relation is chosen
     * in the popover of its pill.
     */
    override getSheetComponent({ saveHandler, appliedHandler }: UIFilterSheetHandlers): ComponentWithProperties {
        if (!this.builder.isRelation) {
            return AsyncComponent(() => import('./UIFilterGroupSheetView.vue'), {
                filter: this,
                saveHandler,
                appliedHandler,
            });
        }
        return AsyncComponent(() => import('./UIFilterSheetRootView.vue'), {
            filter: this,
            title: Formatter.capitalizeFirstLetter(this.builder.name),
            nested: true,
            saveHandler,
            appliedHandler,
        });
    }

    override get styledDescription(): StyledDescription {
        const array = this.filters.map(b => b.styledDescription);
        const last = array.pop();

        if (last === undefined) {
            return [];
        }

        const plast = array.pop();
        const flattened = array.flatMap(a => [...a, { text: ', ', style: 'gray' }]);
        if (plast) {
            flattened.push(...plast);
        }

        if (flattened.length > 0) {
            flattened.push({ text: this.mode === GroupUIFilterMode.And ? ' en ' : ' of ', style: 'gray' });
        }

        flattened.push(...last);

        if (this.isInverted && !this.builder.isRelation) {
            flattened.unshift({ text: $t('Niet') + ': ', style: 'gray' });
        }

        if (this.builder.wrapper) {
            const prefix: typeof flattened = [];
            prefix.push({
                text: $t('%bN') + ' ',
                style: 'gray',
                choices: [
                    {
                        id: 'false',
                        text: $t('%bN'),
                        action: () => this.isInverted = false,
                        isSelected: () => this.isInverted === false,
                    },
                    {
                        id: 'true',
                        text: $t('%bO'),
                        action: () => this.isInverted = true,
                        isSelected: () => this.isInverted === true,
                    },
                ],
            });

            prefix.push({
                text: this.builder.name,
                style: '',
            });

            prefix.push({
                text: ' ' + $t('%bP') + ' ',
                style: 'gray',
            });

            flattened.unshift(...prefix);
        }

        return flattened;
    }
}

function containsUnknownFilter(group: GroupUIFilter): boolean {
    return group.filters.some(f => f instanceof UnknownUIFilter || (f instanceof GroupUIFilter && containsUnknownFilter(f)));
}

type GroupUIFilterBuilderOptions = {
    name?: string;
    icon?: string;
    description?: string;
    wrapFilter?: UIFilterWrapper | null;
    wrapper?: WrapperFilter;
    allowCreation?: boolean;
    defaultMode?: GroupUIFilterMode;
} & (
    /**
     * The filters as one group without a title.
     */
    { builders: UIFilterBuilder[]; builderGroups?: never }
    | { builderGroups: UIFilterBuilderGroup[]; builders?: never }
);

export class GroupUIFilterBuilder implements UIFilterBuilder<GroupUIFilter> {
    /**
     * The filters you can add to this group, in the order they are listed.
     * This order is also the order in which fromFilter tries the builders, so a builder that
     * should read a filter before another one (like a quick filter before a relation filter) comes first.
     */
    builderGroups: UIFilterBuilderGroup[];

    name = $t('%bQ');
    description = '';
    wrapFilter?: UIFilterWrapper | null;
    wrapper?: WrapperFilter;
    allowCreation?: boolean;
    icon?: string;

    /**
     * How filters added to a new group are combined. Use Or when the subfilters exclude each other,
     * such as filters on different values of the same field.
     */
    defaultMode: GroupUIFilterMode;

    private unwrappedGroupBuilder: GroupUIFilterBuilder | null = null;

    constructor(data: GroupUIFilterBuilderOptions) {
        // Groups without filters are left out, so callers can pass groups that depend on settings
        const builderGroups = data.builderGroups ?? [{ builders: data.builders }];
        this.builderGroups = builderGroups.filter(group => group.builders.length > 0);
        this.name = data.name ?? this.name;
        this.description = data.description ?? this.description;
        this.wrapFilter = data.wrapFilter ?? null;
        this.wrapper = data.wrapper;
        this.allowCreation = data.allowCreation;
        this.icon = data.icon;
        this.defaultMode = data.defaultMode ?? GroupUIFilterMode.And;

        markRaw(this);
    }

    /**
     * Whether this is a relation, such as "huidige inschrijving": its filters apply to one related object.
     */
    get isRelation(): boolean {
        return !!this.wrapper || !!this.wrapFilter;
    }

    /**
     * All filters of all groups, in the order they are listed.
     */
    get builders(): UIFilterBuilder[] {
        return this.builderGroups.flatMap(group => group.builders);
    }

    /**
     * The groups to list when you add a filter: without the filters that can't be created, and without groups that end up empty.
     */
    get creatableBuilderGroups(): UIFilterBuilderGroup[] {
        return this.builderGroups
            .map(group => ({ title: group.title, builders: group.builders.filter(builder => builder.allowCreation !== false) }))
            .filter(group => group.builders.length > 0);
    }

    /**
     * The filter group (and/or) inside this group: the same filters without the wrapper.
     * It reads the nested and/or groups of a filter.
     */
    get andOrGroupBuilder(): GroupUIFilterBuilder {
        if (!this.isRelation) {
            return this;
        }
        this.unwrappedGroupBuilder ??= new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: this.builderGroups,
            defaultMode: this.defaultMode,
        });
        return this.unwrappedGroupBuilder;
    }

    create(options: { isInverted?: boolean } = {}): GroupUIFilter {
        const filter = new GroupUIFilter({
            builder: this,
        }, options);
        filter.mode = this.defaultMode;
        return filter;
    }

    /**
     * A builder can wrap its filter in an $and, such as a product group in the cart.
     * Splitting that $and would leave its parts as unknown filters, so that builder reads it as a whole.
     */
    private isAndWrapperOfBuilder(filter: StamhoofdFilter): boolean {
        for (const builder of this.builders) {
            if (typeof builder.wrapper !== 'object' || builder.wrapper === null || !('$and' in builder.wrapper)) {
                continue;
            }
            if (unwrapFilterForBuilder(builder, filter).match) {
                return true;
            }
        }
        return false;
    }

    /**
     * Some filters build an $and or $or by themselves, such as a date filter on one day.
     * Splitting it would turn it into two filters, so a builder that builds exactly this filter gets it as a whole.
     */
    private isReadAsOneFilter(filter: StamhoofdFilter): boolean {
        return this.builders.some((builder) => {
            if (builder instanceof GroupUIFilterBuilder) {
                return false;
            }
            const decoded = builder.fromFilter(filter);
            return decoded !== null && isEqualFilter(decoded.build(), filter);
        });
    }

    /**
     * Reads “niet X” that no filter reads by itself (such as a number filter, or several filters) as a filter group “Niet”
     * with the filters of X. A filter that has an opposite operator, such as “is niet”, reads it before this.
     */
    private readInvertedGroup(filter: StamhoofdFilter): GroupUIFilter | null {
        if (typeof filter !== 'object' || filter === null || Array.isArray(filter)) {
            return null;
        }
        const keys = Object.keys(filter);
        if (keys.length !== 1 || keys[0] !== '$not') {
            return null;
        }
        const group = this.andOrGroupBuilder.fromFilter((filter as StamhoofdNotFilter).$not);
        // A group that only knows some of the filters, such as one questionnaire inside the filters of a member, leaves
        // the filter to a group that knows all of them
        if (!(group instanceof GroupUIFilter) || group.filters.length === 0 || containsUnknownFilter(group)) {
            return null;
        }
        group.isInverted = !group.isInverted;
        return group;
    }

    /**
     * Reads a stored filter, such as from the URL or local storage, as the root filter of a list. Reading simplifies the
     * filter (see `flatten`), and a filter that is not an “en” group, such as one with “of”, becomes the only filter of
     * an “en” root, so the pills of the list combine with “en” and + Filter adds a filter next to it.
     */
    fromStoredFilter(filter: StamhoofdFilter): GroupUIFilter {
        const flattened = this.fromFilter(filter)?.flatten() ?? null;
        if (flattened instanceof GroupUIFilter && flattened.builder === this && !flattened.isInverted && flattened.mode === GroupUIFilterMode.And) {
            return flattened;
        }
        const root = this.create();
        if (flattened) {
            root.mode = GroupUIFilterMode.And;
            root.filters = [flattened];
        }
        return root;
    }

    fromFilter(filter: StamhoofdFilter): UIFilter | null {
        const result = unwrapFilterForBuilder(this, filter);
        if (!result.match) {
            filter = [];
        } else {
            filter = result.markerValue ?? [];
        }

        let mode = GroupUIFilterMode.And;
        if (typeof filter === 'object' && filter !== null && ('$and' in filter) && !this.isAndWrapperOfBuilder(filter) && !this.isReadAsOneFilter(filter)) {
            filter = filter.$and;
            mode = GroupUIFilterMode.And;
        }

        if (typeof filter === 'object' && filter !== null && ('$or' in filter) && !this.isReadAsOneFilter(filter)) {
            filter = filter.$or;
            mode = GroupUIFilterMode.Or;
        }

        // Match
        const subfilters: UIFilter[] = [];
        const queue = Array.isArray(filter) ? filter.slice() : [filter];
        let c = 0;

        while (queue.length && c < 200) {
            c++;
            const f = queue.shift();
            if (f === undefined) {
                break;
            }

            for (const builder of [this.andOrGroupBuilder, ...this.builders, new UnknownFilterBuilder()]) {
                if (builder === this && f === filter) {
                    // would cause recursion
                    continue;
                }

                if (builder instanceof UnknownFilterBuilder) {
                    const inverted = this.readInvertedGroup(f);
                    if (inverted) {
                        subfilters.push(inverted);
                        break;
                    }
                }
                const decoded = builder.fromFilter(f);

                if (decoded !== null) {
                    if (decoded instanceof GroupUIFilter && (!decoded.filters.length || decoded.filters.every(f => f instanceof UnknownUIFilter))) {
                        continue;
                    }

                    // do we have a leftover?
                    const unwrappedF = unwrapFilterForBuilder(builder, f);

                    const dd = decoded.flatten() ?? decoded;

                    if (unwrappedF.leftOver) {
                        // Keep processing this leftover one
                        queue.push(unwrappedF.leftOver);
                    }
                    subfilters.push(dd);
                    break;
                }
            }
        }

        const groupFilter = this.create();
        groupFilter.filters = subfilters;
        groupFilter.mode = mode;
        if (result.isInverted) {
            groupFilter.isInverted = true;
        }
        return groupFilter;
    }
}
