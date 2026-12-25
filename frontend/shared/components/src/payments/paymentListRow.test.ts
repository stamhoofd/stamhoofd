import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg';
import { BalanceItem, BalanceItemPaymentDetailed, PaymentCustomer, PaymentGeneral, PaymentMethod, PaymentStatus, PaymentStatusHelper, PaymentType, PaymentTypeHelper } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test } from 'vitest';
import { Column } from '#tables/classes/Column';
import { ListRowFields } from '#tables/classes/ListRow';
import { paymentListRow } from './paymentListRow';

function createColumn(id: string, enabled = false, getValue: (payment: PaymentGeneral) => unknown = () => id) {
    return new Column<PaymentGeneral, unknown>({ id, name: id, enabled, getValue });
}

function getContent(data: Partial<PaymentGeneral>, ...columns: (string | Column<PaymentGeneral, unknown>)[]) {
    const payment = PaymentGeneral.create({ method: PaymentMethod.Bancontact, ...data });
    const content = paymentListRow.getContent(payment, new ListRowFields(payment, columns.map(column => typeof column === 'string' ? createColumn(column) : column)));
    return { ...content, facts: content.facts?.filter(Boolean), pills: content.pills?.map(pill => pill?.label) };
}

test.each<[PaymentStatus, PaymentType, { pill?: 'status' | 'type'; typeAsText?: true }]>([
    [PaymentStatus.Succeeded, PaymentType.Payment, {}],
    [PaymentStatus.Pending, PaymentType.Payment, { pill: 'status' }],
    [PaymentStatus.Succeeded, PaymentType.Refund, { pill: 'type' }],
    [PaymentStatus.Failed, PaymentType.Refund, { pill: 'status', typeAsText: true }],
])('a %s %s only shows a pill for what is not normal', (status, type, { pill, typeAsText }) => {
    const names = {
        status: PaymentStatusHelper.getNameCapitalized(status),
        type: Formatter.capitalizeFirstLetter(PaymentTypeHelper.getName(type)),
    };
    expect(getContent({ status, type }, 'status', 'type')).toMatchObject({ pills: pill ? [names[pill]] : [], facts: typeAsText ? [names.type] : [] });
    expect(getContent({ status, type })).toMatchObject({ pills: [], facts: [] });
});

test('says the method in text when there is no logo that shows it', () => {
    const field = createColumn('method', true, payment => payment.method);
    const { get } = paymentListRow.thumbnail!;
    expect(get(PaymentGeneral.create({ method: PaymentMethod.Bancontact }))).toMatchObject({ src: bancontact, label: 'Bancontact' });
    expect(getContent({ method: PaymentMethod.Bancontact }, field).facts).toEqual([]);

    expect(get(PaymentGeneral.create({ method: PaymentMethod.Transfer })).label).toBeUndefined();
    expect(getContent({ method: PaymentMethod.Transfer }, field).facts).toEqual([PaymentMethod.Transfer]);
});

test('summarizes a payment for several items', () => {
    const balanceItemPayments = ['Kamp', 'T-shirt', 'Kalender'].map(name => BalanceItemPaymentDetailed.create({ price: 5, balanceItem: BalanceItem.create({ name }) }));
    expect(getContent({ balanceItemPayments: balanceItemPayments.slice(0, 1) }, 'description').facts).toEqual(['Kamp']);
    expect(getContent({ balanceItemPayments }, 'description').facts).toEqual(['Kamp + 2 andere']);
});

test('is named after the customer', () => {
    expect(paymentListRow.getTitle(PaymentGeneral.create({ method: PaymentMethod.Transfer, customer: PaymentCustomer.create({ firstName: 'Lotte' }) }))).toBe('Lotte');
    expect(paymentListRow.getTitle(PaymentGeneral.create({ method: PaymentMethod.Transfer }))).not.toBe('');
});

test('shows the status by default, and the method or message only in a table where it differs', () => {
    expect(['status', 'type', 'price', 'method', 'transferDescription', 'id'].filter(id => paymentListRow.isDefaultField(createColumn(id)))).toEqual(['status', 'type', 'price']);
    expect(['method', 'transferDescription', 'customer.name'].filter(id => paymentListRow.isDefaultField(createColumn(id, true)))).toEqual(['method', 'transferDescription']);
});
