import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { CartItem, Organization, PrivateOrderWithTickets, PrivateWebshop, Product, ProductType, TicketPrivate } from '@stamhoofd/structures';
import { TicketBuilder } from '@stamhoofd/ticket-builder';
import { expect, onTestFinished, test, vi } from 'vitest';
import { SheetJsWriterAdapter } from '../../../classes/SheetJsWriterAdapter';
import { exportOrdersToExcel } from './orders/excel/exportOrdersToExcel';
import { getSelectableWorkbook } from './orders/excel/getSelectableWorkbook';
import { useTicketOrders } from './webshopOrderTestHelpers';

test.each(['PDF', 'Excel'])('checks access before saving a real %s file after generation', async (format) => {
    const { manager, preview } = await useTicketOrders();
    const signal = manager.syncSignal;
    const organization = Organization.create({});
    const webshop = PrivateWebshop.create({ id: preview.id });
    const product = Product.create({ type: ProductType.Ticket });
    webshop.products = [product];
    const order = PrivateOrderWithTickets.create({ id: 'a', number: 1, webshopId: preview.id });
    const item = CartItem.create({ product, productPrice: product.prices[0] });
    order.data.cart.items = [item];
    const ticket = TicketPrivate.create({ secret: 'private', orderId: order.id, itemId: item.id, index: 1, total: 1 });
    order.tickets = [ticket];
    const save = vi.spyOn(AppManager.shared, 'downloadFile').mockResolvedValue();
    onTestFinished(() => save.mockRestore());
    const assertAccess = () => manager.assertCachedOrderAccess(signal);
    await assertAccess();

    if (format === 'PDF') {
        const builder = new TicketBuilder([ticket.getPublic(order)], webshop, organization, order);
        const drawItems = builder.drawItems.bind(builder);
        vi.spyOn(builder, 'drawItems').mockImplementationOnce(async () => {
            await drawItems();
            await manager.rememberOrderDenial(signal);
        });
        const canSave = vi.fn(async () => {
            try {
                await assertAccess();
                return true;
            } catch (error) {
                expect(error).toMatchObject({ code: 'permission_denied' });
                return false;
            }
        });
        await builder.download(canSave);
        expect(canSave).toHaveBeenCalledOnce();
    } else {
        const ready = vi.spyOn(SheetJsWriterAdapter.prototype, 'ready').mockImplementationOnce(() => manager.rememberOrderDenial(signal));
        const abort = vi.spyOn(SheetJsWriterAdapter.prototype, 'abort');
        onTestFinished(() => {
            ready.mockRestore();
            abort.mockRestore();
        });
        const { workbook, sheets } = getSelectableWorkbook(webshop, [order], organization);
        await expect(exportOrdersToExcel({ webshop, orders: [order], sheets, filter: workbook.getFilter(), assertAccess })).rejects.toMatchObject({ code: 'permission_denied' });
        expect(abort).toHaveBeenCalledOnce();
    }
    expect(save).not.toHaveBeenCalled();
});
