import visa from '@stamhoofd/assets/images/partners/icons/visa.svg';
import { PaymentProvider } from '@stamhoofd/structures';
import { PaymentMandate, PaymentMandateDetails, PaymentMandateStatus, PaymentMandateType } from '@stamhoofd/structures/PaymentMandate.js';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { Directive } from 'vue';
import PaymentMandateRow from './PaymentMandateRow.vue';

/** Puts the text of the tooltip on the element, so the test can read it. */
const tooltip: Directive<HTMLElement, string | null> = {
    mounted: (el, binding) => {
        el.dataset.tooltip = binding.value ?? '';
    },
};

function renderMandate(options: { type: PaymentMandateType; status: PaymentMandateStatus; brand?: string; isDefault?: boolean }) {
    const mandate = PaymentMandate.create({
        id: 'mandate',
        type: options.type,
        status: options.status,
        isDefault: options.isDefault ?? false,
        provider: PaymentProvider.Mollie,
        createdAt: new Date(2026, 0, 1),
        details: PaymentMandateDetails.create({ cardNumber: '1234', brand: options.brand ?? null, iban: options.type === PaymentMandateType.DirectDebit ? 'BE68539007547034' : null }),
    });
    const { container } = render(PaymentMandateRow, {
        props: { mandate },
        global: {
            config: { globalProperties: { $t: (key: string) => $t(key) } as any },
            directives: { tooltip },
        },
    });
    return container.querySelector<HTMLElement>('.st-thumbnail')!;
}

test('shows the logo of the card brand at 24 px in a gray square, with the default mandate as badge', async () => {
    const thumbnail = renderMandate({ type: PaymentMandateType.CreditCard, status: PaymentMandateStatus.Valid, brand: 'Visa', isDefault: true });
    const logo = thumbnail.querySelector('img')!;
    await expect.poll(() => logo.complete && logo.naturalWidth > 0).toBe(true);

    expect(logo.getAttribute('src')).toBe(visa);
    expect(thumbnail.getBoundingClientRect().width).toBe(36);
    expect(logo.getBoundingClientRect().width).toBe(24);
    expect(thumbnail.dataset.variant).toBe('gray');
    expect(thumbnail.querySelector('.badge .icon.success')!.getAttribute('data-variant')).toBe('success');
    // 20 px, like the legacy mandate status icons
    expect(thumbnail.querySelector('.badge .icon.success')!.getBoundingClientRect().width).toBe(20);
    expect(thumbnail.dataset.tooltip).toBe($t('%1QF'));
});

test('shows an invalid mandate on a red square with an error badge', () => {
    const thumbnail = renderMandate({ type: PaymentMandateType.CreditCard, status: PaymentMandateStatus.Invalid, brand: 'Maestro', isDefault: true });

    expect(thumbnail.dataset.variant).toBe('error');
    expect(thumbnail.querySelector('img')).toBeNull();
    expect(thumbnail.querySelector('.fallback-icon.card')).not.toBeNull();
    expect(thumbnail.querySelector('.badge .icon.error')!.getAttribute('data-variant')).toBe('error');
    expect(thumbnail.dataset.tooltip).toBe($t('%1S9'));
});

test('shows a pending direct debit mandate with a bank icon and a clock', () => {
    const thumbnail = renderMandate({ type: PaymentMandateType.DirectDebit, status: PaymentMandateStatus.Pending });

    expect(thumbnail.dataset.variant).toBe('gray');
    expect(thumbnail.querySelector('.fallback-icon.bank')!.getBoundingClientRect().width).toBe(24);
    // Light gray, like the legacy gray icon class
    const gray = 'rgb(1, 2, 3)';
    thumbnail.style.setProperty('--color-gray-4', gray);
    expect(getComputedStyle(thumbnail.querySelector('.badge .icon.clock')!).color).toBe(gray);
    expect(thumbnail.dataset.tooltip).toBe($t('%1SQ'));
});
