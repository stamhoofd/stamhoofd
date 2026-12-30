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

/** The width of an amount in em, with the widest digit (0) and symbol (%) of our font, so it always fits. */
export function getTextWidth(text: string) {
    return [...text].reduce((width, character) => width + (/\d/.test(character) ? 0.71 : /[.,\s]/.test(character) ? 0.29 : 0.9), 0);
}
