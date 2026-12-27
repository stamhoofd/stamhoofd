import type { Organization, SeatingPlan, WebshopPreview } from '@stamhoofd/structures';

/**
 * The seating plans of the other webshops, to copy to this webshop. Copies of the same seating plan often have the same
 * name, so only the last one of every name is included.
 */
export function getOtherSeatingPlans(organization: Organization, webshopId: string) {
    const map = new Map<string, { seatingPlan: SeatingPlan; webshop: WebshopPreview }>();
    for (const webshop of organization.webshops) {
        if (webshop.id === webshopId) {
            continue;
        }
        for (const seatingPlan of webshop.meta.seatingPlans) {
            map.set(seatingPlan.name, { seatingPlan, webshop });
        }
    }
    return [...map.values()];
}
