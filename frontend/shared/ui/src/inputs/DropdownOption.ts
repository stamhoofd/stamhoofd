import type { IconVariant } from '../typography/IconVariant.ts';

/** An option of an STDropdown that opens a menu instead of the native list of the browser. */
export interface DropdownOption<T = any> {
    value: T;
    label: string;
    /** Smaller gray text below the label, only in the menu. With `descriptionInDetails` it is behind an info button instead. */
    description?: string;
    /** A few words in smaller gray text after the label, in the menu and in the closed dropdown, such as the ages of an age group. Without enough room in the closed dropdown the label is cut off, and the detail stays visible. */
    detail?: string;
    /** Title of the section of the menu that has this option. Sections have the order of their first option. */
    section?: string;
    /** URL of a small square image before the label, in the menu and in the closed dropdown, such as the logo of a payment provider. */
    image?: string;
    /** URL of a country flag before the label, smaller than an image. */
    flag?: string;
    /** Icon before the label, in the menu and in the closed dropdown. With an image, only shown when the image can't be loaded. */
    icon?: string;
    /** Color of the icon, e.g. for a status. */
    iconVariant?: IconVariant;
}
