/** One condition in the text of a relation or group pill. Name and value are dark, the operator is gray. */
export type FilterPillCondition = {
    name: string;
    operator?: string;
    value?: string;
};

/** A part of an STFilterPill with its own click zone. A relation or group pill uses `value` for its conditions. */
export type FilterPillSegment = 'name' | 'operator' | 'value';
