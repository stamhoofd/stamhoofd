import type { InjectionKey, Ref } from 'vue';

/** One condition in the text of a relation or group pill. Name and value are dark, the operator is gray. */
export type FilterPillCondition = {
    name: string;
    operator?: string;
    value?: string;
};

/** A part of an STFilterPill with its own click zone. A relation or group pill uses `value` for its conditions. */
export type FilterPillSegment = 'name' | 'operator' | 'value';

/** Size and width of the pills in a container that lays them out, such as STConditionList. A prop on the pill wins. */
export type FilterPillLayout = {
    size: 'small' | 'medium' | 'large';
    width: 'auto' | 'full';
};

export const filterPillLayoutKey: InjectionKey<Ref<FilterPillLayout>> = Symbol('FilterPillLayout');

/** How the conditions of an STConditionList are combined: all of them (“en”) or one of them (“of”). */
export type ConditionMode = 'and' | 'or';
