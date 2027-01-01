import type { StatusVariant } from '../typography/StatusVariant.ts';

/** One part of an STProportionBar. */
export interface ProportionBarItem {
    key: string;
    /** Translated text after the number in the legend, such as "aanwezig". */
    label: string;
    /** How many of the total. Zero has no segment in the bar, but stays in the legend. */
    value: number;
    variant?: StatusVariant;
}
