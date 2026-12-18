export enum StringFilterMode {
    Contains = 'Contains',
    Equals = 'Equals',
    NotContains = 'NotContains',
    NotEquals = 'NotEquals',
    NotEmpty = 'NotEmpty',
    Empty = 'Empty',
}

/** "Is leeg" and "Is niet leeg" need no text. */
export function stringFilterModeIgnoresValue(mode: StringFilterMode) {
    return mode === StringFilterMode.Empty || mode === StringFilterMode.NotEmpty;
}
