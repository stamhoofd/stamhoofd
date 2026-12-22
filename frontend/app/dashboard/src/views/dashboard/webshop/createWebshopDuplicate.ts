import { PrivateWebshop, WebshopMetaData, WebshopStatus } from '@stamhoofd/structures';

export function createWebshopDuplicate(webshop: PrivateWebshop): PrivateWebshop {
    const duplicate = PrivateWebshop.create({
        ...webshop.clone(),
        id: undefined,
    }).patch({
        meta: WebshopMetaData.patch({
            status: WebshopStatus.Open,
            noServiceFees: false,
            availableUntil: null,
            openAt: null,
        }),
    });
    duplicate.clearStock();
    return duplicate;
}
