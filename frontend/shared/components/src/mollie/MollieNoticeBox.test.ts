import { BuckarooSettings, MollieOnboarding, MollieStatus, Organization, OrganizationPrivateMetaData } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import MollieNoticeBox from './MollieNoticeBox.vue';

const healthy = { canReceivePayments: true, canReceiveSettlements: true, status: MollieStatus.Completed };
const blocked = { ...healthy, canReceivePayments: false, status: MollieStatus.NeedsData };

function renderText({ fullAccess = false, onboarding, buckaroo = false }: { fullAccess?: boolean; onboarding: Partial<MollieOnboarding> | null; buckaroo?: boolean }) {
    const organization = Organization.create({
        privateMeta: OrganizationPrivateMetaData.create({
            mollieOnboarding: onboarding && MollieOnboarding.create({ ...healthy, ...onboarding }),
            buckarooSettings: buckaroo ? BuckarooSettings.create({}) : null,
        }),
    });

    const screen = render(MollieNoticeBox, {
        global: {
            provide: {
                $context: { organization, auth: { hasFullAccess: () => fullAccess } },
            },
            config: {
                globalProperties: { $t: (globalThis as any).$t } as any,
            },
        },
    });
    return screen.container.textContent?.trim();
}

test.each([
    ['payments are blocked', { ...blocked, canReceiveSettlements: false, missingScopes: ['balances.read'] }, 'geen online betalingen ontvangen via Mollie. Vraag een hoofdbeheerder'],
    ['payments are blocked during the review', { ...blocked, status: MollieStatus.InReview }, 'geen online betalingen ontvangen via Mollie. Vraag een hoofdbeheerder'],
    ['settlements are blocked', { canReceiveSettlements: false, status: MollieStatus.NeedsData }, 'geen uitbetalingen ontvangen van Mollie. Vraag een hoofdbeheerder'],
    ['Mollie needs data', { status: MollieStatus.NeedsData }, 'Mollie heeft nog gegevens nodig. Vraag een hoofdbeheerder'],
    ['permissions are missing', { missingScopes: ['balances.read'] }, 'Mollie moet opnieuw gekoppeld worden. Vraag een hoofdbeheerder'],
])('Asks to tell a full administrator when %s', (_, onboarding, text) => {
    expect(renderText({ onboarding })).toContain(text);
});

test.each([
    ['Mollie works during a review', { onboarding: { status: MollieStatus.InReview } }],
    ['there are no problems', { onboarding: {} }],
    ['Mollie is not connected', { onboarding: null }],
    ['Buckaroo replaces Mollie', { onboarding: blocked, buckaroo: true }],
    ['a full administrator sees the warning with a button instead', { onboarding: blocked, fullAccess: true }],
])('Shows nothing when %s', (_, options) => {
    expect(renderText(options)).toBe('');
});
