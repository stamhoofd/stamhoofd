import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg';
import bancontactPay from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import ideal from '@stamhoofd/assets/images/partners/icons/ideal.svg';
import mastercard from '@stamhoofd/assets/images/partners/icons/mastercard.svg';
import { PaymentCustomer, PaymentGeneral, PaymentMethod, PaymentMethodHelper, PaymentType } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, test } from 'vitest';
import { Column } from '#tables/classes/Column';
import PaymentListRow from './PaymentListRow.vue';

enableAutoUnmount(afterEach);

const method = new Column<PaymentGeneral, PaymentMethod>({
    id: 'method', name: 'Betaalmethode',
    getValue: payment => payment.method,
    format: value => PaymentMethodHelper.getNameCapitalized(value),
});

const thumbnails: Record<PaymentMethod, { icon: string; src?: string }> = {
    [PaymentMethod.Bancontact]: { icon: 'card', src: bancontact },
    [PaymentMethod.Payconiq]: { icon: 'card', src: bancontactPay },
    [PaymentMethod.iDEAL]: { icon: 'bank', src: ideal },
    [PaymentMethod.CreditCard]: { icon: 'card', src: mastercard },
    [PaymentMethod.PointOfSale]: { icon: 'location' },
    [PaymentMethod.Transfer]: { icon: 'bank' },
    [PaymentMethod.DirectDebit]: { icon: 'date-time' },
    [PaymentMethod.AccountDeductions]: { icon: 'arrow-swap' },
    [PaymentMethod.Unknown]: { icon: 'help' },
};

test.each(Object.values(PaymentMethod))('toggles both the method and icon for %s', async (value) => {
    const payment = PaymentGeneral.create({ method: value, customer: PaymentCustomer.create({ firstName: 'Lotte' }) });
    const wrapper = mount(PaymentListRow, { props: { payment, columns: [method] } });
    expect(wrapper.text()).toContain(method.getFormattedValue(payment));
    expect(wrapper.getComponent(STThumbnail).props('icon')).toBe(thumbnails[value].icon);
    expect(wrapper.find('img').exists() ? wrapper.get('img').attributes('src') : undefined).toBe(thumbnails[value].src);
    await wrapper.setProps({ columns: [] });
    expect(wrapper.findComponent(STThumbnail).exists()).toBe(false);
    expect(wrapper.text()).toBe('Lotte');
});

test('distinguishes a reallocation from an unknown method', () => {
    const payment = PaymentGeneral.create({ method: PaymentMethod.Unknown, type: PaymentType.Reallocation });
    const wrapper = mount(PaymentListRow, { props: { payment, columns: [method] } });
    expect(wrapper.getComponent(STThumbnail).props('icon')).toBe('wand');
});

test('updates the logo when reusing the same row for a different payment', async () => {
    const payment = PaymentGeneral.create({ method: PaymentMethod.Bancontact });
    const wrapper = mount(PaymentListRow, { props: { payment, columns: [method] } });
    const src = wrapper.get('img').attributes('src');
    await wrapper.setProps({ payment: PaymentGeneral.create({ method: PaymentMethod.iDEAL }) });
    expect(wrapper.get('img').attributes('src')).not.toBe(src);
    await wrapper.setProps({ payment: PaymentGeneral.create({ method: PaymentMethod.Transfer }) });
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.getComponent(STThumbnail).props('icon')).toBe('bank');
});
