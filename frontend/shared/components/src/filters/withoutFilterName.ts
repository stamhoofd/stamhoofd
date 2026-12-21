/**
 * A name that starts with the name of its filter, such as the period “Werkjaar 2024 - 2025” in the filter “Werkjaar”,
 * shows without it: in a pill (“Werkjaar is 2024 - 2025”) and in the options of a sub filter.
 */
export function withoutFilterName(value: string, filterName: string) {
    const prefix = filterName + ' ';
    return value.length > prefix.length && value.slice(0, prefix.length).toLocaleLowerCase() === prefix.toLocaleLowerCase() ? value.slice(prefix.length) : value;
}
