import type { FilterOptionVisual } from '../filters/FilterOptionVisual';

/**
 * An object a recipient filter refers to by its id, such as a group, webshop or document template.
 */
export type RecipientObject = FilterOptionVisual & {
    name: string;
    /** Tells apart objects with the same name in the menu that lists them all, such as the number of an order. */
    rightText?: string;
    /** The name of what the object belongs to, such as the webshop of an order. */
    parentName?: string;
    /** For the last object, that stands for all objects that are not known, such as “2 onbekende groepen”: how many. */
    unknownAmount?: number;
    /** The member of a registration. A member with several selected registrations is listed once. */
    memberId?: string;
};

/**
 * Objects shown in full before the others are counted (“Kapoenen, Welpen +2”), like the values of the other filter pills.
 */
export const maxVisibleObjects = 2;

export function countObjects(objects: RecipientObject[]): number {
    return objects.reduce((total, object) => total + (object.unknownAmount ?? 1), 0);
}

/**
 * The names of the objects, such as “Kapoenen, Welpen +2”.
 */
export function summarizeObjects(objects: RecipientObject[]): string {
    const hidden = countObjects(objects.slice(maxVisibleObjects));
    const visible = objects.slice(0, maxVisibleObjects).map(object => object.name).join(', ');
    return hidden > 0 ? `${visible} +${hidden}` : visible;
}
