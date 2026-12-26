import { PrivateWebshop, WebshopMetaData, WebshopStatus } from '@stamhoofd/structures';

/**
 * The opening and closing date are hidden while creating a webshop. They are only kept when the webshop still has to
 * open: the copy would open straight away without them.
 */
export function createWebshopDuplicate(webshop: PrivateWebshop): PrivateWebshop {
    const { availableUntil, openAt } = webshop.meta;
    const opensLater = openAt !== null && openAt > new Date();
    const duplicate = PrivateWebshop.create({
        ...webshop.clone(),
        id: undefined,
    }).patch({
        meta: WebshopMetaData.patch({
            status: WebshopStatus.Open,
            noServiceFees: false,
            availableUntil: opensLater ? availableUntil : null,
            openAt: opensLater ? openAt : null,
        }),
    });
    duplicate.clearStock();
    return duplicate;
}
