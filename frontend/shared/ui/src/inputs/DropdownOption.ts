import type { IconVariant } from '../typography/IconVariant.ts';

/** An option of an STDropdown that opens a menu instead of the native list of the browser. */
export interface DropdownOption<T = any> {
    value: T;
    label: string;
    /** Smaller gray text below the label, only in the menu. */
    description?: string;
    /** URL of a small square image before the label, in the menu and in the closed dropdown, such as the logo of a payment provider. */
    image?: string;
    /** URL of a country flag before the label, smaller than an image. */
    flag?: string;
    /** Icon before the label, in the menu and in the closed dropdown. With an image, only shown when the image can't be loaded. */
    icon?: string;
    /** Markup of an own svg icon, instead of `icon`. Needs a `color`. */
    svg?: string;
    /** Hex color (#rrggbb) of the resource. The icon then shows on a small square in the hue of this color, instead of in `iconVariant`. */
    color?: string;
    /** Color of the icon, e.g. for a status. */
    iconVariant?: IconVariant;
}
