import { BalanceItem, BalanceItemPaymentDetailed, BalanceItemRelation, BalanceItemRelationType, BalanceItemType, PaymentGeneral, PaymentMethod, PaymentStatus, TranslatedString } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import PaymentSuccessView from './PaymentSuccessView.vue';

const TRANSFER_DESCRIPTION = 'Je betaling wordt als betaald gemarkeerd zodra we je overschrijving hebben ontvangen. Dat kan enkele dagen duren.';

function relation(name: string) {
    return BalanceItemRelation.create({ id: name, name: new TranslatedString(name) });
}

const otherItem = () => BalanceItem.create({ type: BalanceItemType.Other, name: 'Lidgeld', amount: 1, unitPrice: 40_00_00 });

function renderView(method: PaymentMethod, status: PaymentStatus, balanceItem: BalanceItem = otherItem()) {
    const payment = PaymentGeneral.create({
        method,
        status,
        price: 40_00_00,
        balanceItemPayments: [BalanceItemPaymentDetailed.create({ price: 40_00_00, balanceItem })],
    });

    render(PaymentSuccessView, {
        props: { payment },
        global: {
            components: { STNavigationBar },
            provide: {
                $context: { updateData: vi.fn().mockResolvedValue(undefined) },
                $memberManager: { family: { checkout: { clear: vi.fn() } } },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_show: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $isMobile: false,
                    $isPhone: false,
                    $isIOS: false,
                    $isAndroid: false,
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });
}

test('a transfer that still has to be paid is not announced as a succeeded payment', async () => {
    renderView(PaymentMethod.Transfer, PaymentStatus.Created);

    await expect.element(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveTextContent('In afwachting van betaling');
    await expect.element(page.getByText(TRANSFER_DESCRIPTION)).toBeVisible();
});

test('a payment on site that still has to be paid is not announced as a succeeded payment', async () => {
    renderView(PaymentMethod.PointOfSale, PaymentStatus.Created);

    await expect.element(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveTextContent('In afwachting van betaling');
    await expect.element(page.getByText('Je moet dit bedrag nog ter plaatse betalen.')).toBeVisible();
});

test('a succeeded payment is announced as succeeded', async () => {
    renderView(PaymentMethod.Bancontact, PaymentStatus.Succeeded);

    await expect.element(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveTextContent('Betaling gelukt!');
});

test('a registration by transfer keeps its title and explains that the transfer is awaited', async () => {
    renderView(PaymentMethod.Transfer, PaymentStatus.Created, BalanceItem.create({
        type: BalanceItemType.Registration,
        amount: 1,
        unitPrice: 40_00_00,
        relations: new Map([
            [BalanceItemRelationType.Group, relation('Kapoenen')],
            [BalanceItemRelationType.Member, relation('Lotte')],
        ]),
    }));

    await expect.element(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveTextContent('Hoera! Lotte werd ingeschreven voor Kapoenen');
    await expect.element(page.getByText(TRANSFER_DESCRIPTION)).toBeVisible();
});

test('a platform membership by transfer that still has to be paid is not announced as paid', async () => {
    renderView(PaymentMethod.Transfer, PaymentStatus.Created, BalanceItem.create({
        type: BalanceItemType.PlatformMembership,
        amount: 1,
        unitPrice: 40_00_00,
        relations: new Map([
            [BalanceItemRelationType.MembershipType, relation('Jaarlidmaatschap')],
            [BalanceItemRelationType.Member, relation('Lotte')],
        ]),
    }));

    await expect.element(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveTextContent('In afwachting van betaling');
});

test('a direct debit in progress keeps its message', async () => {
    renderView(PaymentMethod.DirectDebit, PaymentStatus.Pending);

    await expect.element(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveTextContent('Betaling in verwerking');
    await expect.element(page.getByText('Het kan enkele dagen duren voor we een bevestiging krijgen van je betaling. Je ontvangt een e-mail als de betaling nog zou mislukken.')).toBeVisible();
});
