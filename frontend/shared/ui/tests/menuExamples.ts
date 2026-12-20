import { givers, jins, jonggivers, kapoenen, leiding, welpen } from './sampleImages.ts';

/**
 * Story decorator that shows a menu on the surface of a positionable sheet, 270 px wide like the compact filter menu.
 * With the `fullWidth` parameter, the menu fills the viewport, like in a bottom sheet on a phone. Without it, the
 * surface sets the widths a positionable sheet sets, so a wide menu is 400 px wide.
 */
export function menuSurface(_story: unknown, context: { parameters: { fullWidth?: boolean } }) {
    const fullWidth = !!context.parameters.fullWidth;
    return {
        template: `
            <div style="padding: ${fullWidth ? '0' : '24px'}">
                <div style="display: flex; flex-direction: column; width: ${fullWidth ? '100%' : 'fit-content; --st-menu-sheet-width: 270px; --st-menu-sheet-wide-width: 400px'}; max-height: 640px; overflow: hidden; box-sizing: border-box; border: 1px solid var(--color-border, #d1d1d1); border-radius: 16px; background: var(--color-background, #fff); box-shadow: 0 20px 25px rgba(0, 0, 0, 0.05), 0 20px 20px rgba(0, 0, 0, 0.05), 0 20px 10px rgba(0, 0, 0, 0.05)">
                    <story />
                </div>
            </div>`,
    };
}

export type ExampleFilter = { label: string; icon: string; type?: 'choice' | 'number' | 'date' | 'text' };

export const filterSections: { title?: string; filters: ExampleFilter[] }[] = [
    {
        filters: [
            { label: 'Leeftijdsgroep', icon: 'group' },
            { label: 'Wachtlijst', icon: 'hourglass' },
            { label: 'Activiteit', icon: 'event' },
            { label: 'Functie', icon: 'team' },
            { label: 'Leeftijd', icon: 'history', type: 'number' },
            { label: 'Geboortedatum', icon: 'calendar', type: 'date' },
            { label: 'Gender', icon: 'user' },
            { label: 'Openstaand bedrag', icon: 'card', type: 'number' },
            { label: 'Ontbrekende gegevens', icon: 'warning' },
        ],
    },
    {
        filters: [
            { label: 'Naam', icon: 'text-style', type: 'text' },
            { label: 'E-mailadres', icon: 'email', type: 'text' },
            { label: 'Telefoonnummer', icon: 'smartphone', type: 'text' },
            { label: 'Adres', icon: 'location', type: 'text' },
        ],
    },
    {
        title: 'Geavanceerd',
        filters: [
            { label: 'Filtergroep (en/of)', icon: 'category' },
            { label: 'Inschrijving waarvoor…', icon: 'links' },
            { label: 'Functie waarvoor…', icon: 'links' },
        ],
    },
];

/** Filters inside a relation, that only show up in search results. */
export const relationSection = {
    title: 'Inschrijving waarvoor…',
    filters: [
        { label: 'Standaard leeftijdsgroep', icon: 'group' },
        { label: 'Werkjaar', icon: 'calendar' },
        { label: 'Prijs', icon: 'card', type: 'number' },
    ] as ExampleFilter[],
};

/** The sections of the filter menu for a search query: matches in one section, then the matches inside a relation. */
export function searchFilters(query: string) {
    const search = query.trim().toLocaleLowerCase();
    if (!search) {
        return filterSections;
    }
    const matches = (filter: ExampleFilter) => filter.label.toLocaleLowerCase().includes(search);
    return [
        { filters: filterSections.flatMap(section => section.filters).filter(matches) },
        { title: relationSection.title, filters: relationSection.filters.filter(matches) },
    ].filter(section => section.filters.length > 0);
}

export const ageGroups = [
    { id: 'kapoenen', name: 'Kapoenen', image: kapoenen, count: 24 },
    { id: 'welpen', name: 'Welpen', image: welpen, count: 31 },
    { id: 'jonggivers', name: 'Jonggivers', image: jonggivers, count: 28 },
    { id: 'givers', name: 'Givers', image: givers, count: 26 },
    { id: 'jins', name: 'Jins', image: jins, count: 14 },
    { id: 'leiding', name: 'Leiding', image: leiding, count: 22 },
];

/** Values with a colored icon instead of an image, like the status of an order. */
export const orderStatuses = [
    { id: 'created', name: 'Nieuw', icon: 'new', variant: 'primary', count: 12 },
    { id: 'prepared', name: 'Verwerkt', icon: 'box', variant: 'secondary', count: 8 },
    { id: 'collect', name: 'Ligt klaar', icon: 'location', variant: 'tertiary', count: 3 },
    { id: 'completed', name: 'Voltooid', icon: 'success', variant: 'success', count: 140 },
    { id: 'canceled', name: 'Geannuleerd', icon: 'canceled', variant: 'error', count: 5 },
] as const;

export type ExampleOperator = { id: string; label: string; withoutValue?: boolean };

export const numberOperators: ExampleOperator[] = [
    { id: 'eq', label: 'Gelijk aan' },
    { id: 'neq', label: 'Niet gelijk aan' },
    { id: 'gt', label: 'Groter dan' },
    { id: 'gte', label: 'Groter dan of gelijk aan' },
    { id: 'lt', label: 'Kleiner dan' },
    { id: 'lte', label: 'Kleiner dan of gelijk aan' },
];

export const dateOperators: ExampleOperator[] = [
    { id: 'eq', label: 'Op' },
    { id: 'neq', label: 'Niet op' },
    { id: 'gt', label: 'Na' },
    { id: 'lt', label: 'Voor' },
];

export const textOperators: ExampleOperator[] = [
    { id: 'contains', label: 'Bevat' },
    { id: 'not-contains', label: 'Bevat niet' },
    { id: 'eq', label: 'Is gelijk aan' },
    { id: 'neq', label: 'Is niet gelijk aan' },
    { id: 'empty', label: 'Is leeg', withoutValue: true },
    { id: 'not-empty', label: 'Is niet leeg', withoutValue: true },
];

/** Events with a date as description: two have the same name. */
export const events = [
    { id: 'weekend-1', name: 'Weekend', description: 'vr 14 – zo 16 maart 2025' },
    { id: 'weekend-2', name: 'Weekend', description: 'vr 9 – zo 11 mei 2025' },
    { id: 'kamp', name: 'Groot kamp voor alle takken samen', description: 'ma 21 juli – do 31 juli 2025 · Scouts en Gidsen Sint-Jan Berchmans' },
    { id: 'quiz', name: 'Quiz', description: 'za 22 november 2025' },
];
