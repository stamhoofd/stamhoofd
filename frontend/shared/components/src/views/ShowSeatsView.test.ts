import { CartItem, CartReservedSeat, Product, ProductType, SeatingMasterplan, SeatingMasterplanZone, SeatingPlan, SeatingPlanCategory, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, TicketPublic, TranslatedString, Webshop, WebshopMetaData } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';

import ShowSeatsView from './ShowSeatsView.vue';

const crew = SeatingPlanCategory.create({ id: 'crew', name: TranslatedString.create('Medewerkers'), adminOnly: true });
const section = SeatingPlanSection.create({
    rows: [SeatingPlanRow.create({ label: 'A', seats: [SeatingPlanSeat.create({ label: '1' }), SeatingPlanSeat.create({ label: '2', category: crew.id })] })],
});

function renderView(admin: boolean, masterplan: SeatingMasterplan | null) {
    const seatingPlan = SeatingPlan.create({ sections: [section], categories: [crew], masterplan });
    const product = Product.create({ type: ProductType.Ticket, seatingPlanId: seatingPlan.id });
    const seat = CartReservedSeat.create({ section: section.id, row: 'A', seat: '1' });
    const item = CartItem.create({ product, productPrice: product.prices[0], seats: [seat] });
    const { container } = render(ShowSeatsView, {
        props: {
            admin,
            webshop: Webshop.create({ products: [product], meta: WebshopMetaData.create({ seatingPlans: [seatingPlan] }) }),
            ticket: TicketPublic.create({ secret: 'seat', index: 1, total: 1, items: [item], seat }),
        },
        global: {
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            stubs: { STNavigationBar: true },
        },
    });
    return container;
}

test.each([
    { admin: true, title: '%Ta', tab: '%sA' },
    { admin: false, title: '%kS', tab: '%agY' },
])('only the customer sees the seat as their own on the floor plan (admin: $admin)', ({ admin, title, tab }) => {
    const $t = (globalThis as any).$t as (key: string) => string;
    const container = renderView(admin, SeatingMasterplan.create({ zones: [SeatingMasterplanZone.create({ sectionId: section.id })] }));
    expect(container.querySelector('h1')!.textContent).toBe($t(title));
    const tabs = [...container.querySelectorAll('[data-testid="seating-masterplan"] button')].map(button => button.textContent.trim());
    expect(tabs).toContain($t(tab));
});

test.each([true, false])('seats for administrators are only occupied for the customer (admin: %s)', (admin) => {
    const container = renderView(admin, null);
    expect(container.querySelectorAll('.seat')).toHaveLength(2);
    expect(container.querySelectorAll('.seat.occupied')).toHaveLength(admin ? 0 : 1);
});
