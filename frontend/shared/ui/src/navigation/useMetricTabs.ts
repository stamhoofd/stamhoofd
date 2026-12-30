import type { InjectionKey, Ref } from 'vue';
import { inject, provide } from 'vue';

export interface MetricTab {
    value: unknown;
    amount: string;
    /** The room in pixels for what is next to the amount, with the space before it. */
    suffixWidth: number;
    element: HTMLElement | null;
}

type MetricTabsContext = {
    selected: Readonly<Ref<unknown>>;
    /** The value of the only tab that is a tab stop. */
    tabStop: Readonly<Ref<unknown>>;
    loading: Readonly<Ref<boolean>>;
    /** The font size at which the amounts of all tabs fit, in CSS. */
    amountSize: Readonly<Ref<string>>;
    select: (value: unknown) => void;
    onKeydown: (event: KeyboardEvent) => void;
    /** Adds a tab. Returns a function that removes it again. */
    register: (tab: Readonly<Ref<MetricTab>>) => () => void;
};

const key: InjectionKey<MetricTabsContext> = Symbol('STMetricTabs');

export function provideMetricTabs(context: MetricTabsContext) {
    provide(key, context);
}

export function useMetricTabs(): MetricTabsContext {
    const context = inject(key, null);
    if (!context) {
        throw new Error('STMetricTab needs an STMetricTabs around it');
    }
    return context;
}

/** The widths in em of the characters of an amount in our semibold font, rounded up. */
const characterWidths: Record<string, number> = {
    '0': 0.71, '1': 0.41, '2': 0.6, '3': 0.61, '4': 0.63, '5': 0.62, '6': 0.64, '7': 0.56, '8': 0.64, '9': 0.64,
    '€': 0.83, '%': 0.87, '.': 0.34, ',': 0.33, ' ': 0.28, '\u00A0': 0.28,
};

/** The width of an amount in em. Other characters count as wide ones, so it always fits. */
export function getTextWidth(text: string) {
    return [...text].reduce((width, character) => width + (characterWidths[character] ?? 0.9), 0);
}
