import type { StatusVariant } from '../typography/StatusVariant.ts';

/** An option of an STStatusPicker. */
export interface StatusOption<T extends string = string> {
    value: T;
    /** Translated text below the icon. A small picker only shows the icon, and uses the text as its name and tooltip. */
    label: string;
    /** Filled icon from the Stamhoofd icon set, such as success, help, canceled or declined. */
    icon: string;
    /** Color of the icon, and of the field when it is chosen. Gray by default. */
    variant?: StatusVariant;
}
