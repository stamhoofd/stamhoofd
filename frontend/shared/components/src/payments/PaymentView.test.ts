import { BalanceItemPaymentDetailed, BalanceItemRelation, BalanceItemRelationType, BalanceItem, BaseOrganization, Organization, PaymentCustomer, PaymentGeneral, PaymentMethod, PaymentStatus, PaymentType, File, Image, Platform, PlatformConfig, Resolution, TranslatedString, User } from '@stamhoofd/structures';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import PaymentView from './PaymentView.vue';

const organization = Organization.create({ name: 'Demovereniging' });
const debtor = BaseOrganization.create({ name: 'Het Zilveren Anker', uri: 'het-zilveren-anker' });

function getRows(payment: PaymentGeneral, { isFinanceDirector = true, user = null as User | null, featureFlags = [] as string[] } = {}) {
    const { container } = render(PaymentView, {
        props: { payment },
        global: {
            stubs: { STNavigationBar: true, PaymentItemsBox: true },
            directives: { tooltip: {} },
            provide: {
                $context: {
                    organization,
                    platform: Platform.create({ config: PlatformConfig.create({ featureFlags }) }),
                    user,
                    auth: { hasFullAccess: () => false, hasPlatformFullAccess: () => false, hasAccessRight: () => isFinanceDirector, canAccessPayment: () => false },
                    authenticatedServer: { request: vi.fn().mockRejectedValue(new Error('No access')) },
                },
                reactive_navigation_present: vi.fn(),
                reactive_navigation_show: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, STAMHOOFD: (globalThis as any).STAMHOOFD, $domains: { getDocs: () => '' }, Formatter, formatDate: String, formatDateTime: String, formatPrice: String, capitalizeFirstLetter: Formatter.capitalizeFirstLetter.bind(Formatter) } as any },
        },
    });
    return {
        picture: container.querySelector('dl img')?.getAttribute('src') ?? null,
        tag: container.querySelector('h1 .st-tag')?.textContent.trim() ?? null,
        rows: [...container.querySelectorAll('dl')[0]!.children].map(row => row.textContent.trim()),
    };
}

function createPayment(data: Partial<PaymentGeneral> = {}) {
    return PaymentGeneral.create({
        organizationId: organization.id,
        method: PaymentMethod.PointOfSale,
        status: PaymentStatus.Succeeded,
        paidAt: new Date(2026, 9, 12),
        customer: PaymentCustomer.create({ firstName: 'An', lastName: 'Willems' }),
        ...data,
    });
}

test('shows the status of a payment and a refund, and none for a reallocation', () => {
    const getTag = (type: PaymentType, status: PaymentStatus) => getRows(createPayment({ type, status })).tag;

    expect(getTag(PaymentType.Payment, PaymentStatus.Succeeded)).toBe('Betaald');
    expect(getTag(PaymentType.Refund, PaymentStatus.Succeeded)).toBe('Terugbetaald');
    expect(getTag(PaymentType.Payment, PaymentStatus.Pending)).toBe('In verwerking');
    expect(getTag(PaymentType.Reallocation, PaymentStatus.Succeeded)).toBeNull();
});

test('shows the member of the paid items once', () => {
    const items = ['Welpen', 'Kampkledij'].map(description => BalanceItemPaymentDetailed.create({
        price: 100,
        balanceItem: BalanceItem.create({ organizationId: organization.id, memberId: 'lotte', description, relations: new Map([[BalanceItemRelationType.Member, BalanceItemRelation.create({ id: 'lotte', name: new TranslatedString('Lotte Peeters') })]]) }),
    }));

    expect(getRows(createPayment({ balanceItemPayments: items })).rows.filter(row => row.startsWith('Lid'))).toHaveLength(1);
});

test('shows the paying organization once, also without access to its outstanding balance', () => {
    const payment = createPayment({ payingOrganizationId: debtor.id, payingOrganization: debtor });

    for (const isFinanceDirector of [true, false]) {
        expect(getRows(payment, { isFinanceDirector }).rows.filter(row => row.includes(debtor.name))).toHaveLength(1);
    }
});

test('shows the picture of an account only to its owner, and only with the feature flag', () => {
    const file = new File({ id: 'photo', server: 'https://files.example.com', path: 'photo.jpg', size: 100 });
    const user = User.create({ email: 'an@demovereniging.be', profilePicture: Image.create({ source: file, resolutions: [new Resolution({ file, width: 240, height: 240 })] }) });
    const createFor = (userId: string) => createPayment({ balanceItemPayments: [BalanceItemPaymentDetailed.create({ price: 100, balanceItem: BalanceItem.create({ organizationId: organization.id, userId }) })] });
    const featureFlags = [profilePictureFeatureFlag];

    expect(getRows(createFor(user.id), { user, featureFlags }).picture).toBe('https://files.example.com/photo.jpg');
    expect(getRows(createFor('someone-else'), { user, featureFlags }).picture).toBeNull();
    expect(getRows(createFor(user.id), { user }).picture).toBeNull();
});
