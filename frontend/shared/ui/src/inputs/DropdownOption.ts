import type { IconVariant } from '../typography/IconVariant.ts';

/** An option of an STDropdown that opens a menu instead of the native list of the browser. */
export interface DropdownOption<T = any> {
    value: T;
    label: string;
    /** Smaller gray text below the label, only in the menu. */
    description?: string;
    /** Icon before the label, in the menu and in the closed dropdown. */
    icon?: string;
    /** Color of the icon, e.g. for a status. */
    iconVariant?: IconVariant;
}
