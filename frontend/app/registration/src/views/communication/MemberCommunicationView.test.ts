import { ColorDirective } from '@stamhoofd/components/directives/ColorDirective.ts';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { EmailStatus, EmailWithRecipients, Organization } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import MemberCommunicationView from './MemberCommunicationView.vue';
import MemberEmailOverview from './MemberEmailOverview.vue';

const emails = vi.hoisted(() => ({ list: [] as unknown[] }));

vi.mock('@stamhoofd/components/fetchers/useUserEmailsObjectFetcher.ts', () => ({
    useUserEmailsObjectFetcher: () => ({
        extendSort: (list: unknown) => list,
        fetch: () => Promise.resolve({ results: emails.list }),
        fetchCount: () => Promise.resolve(emails.list.length),
        requiredFilter: null,
    }),
}));

// Globals that the app registers in VueGlobalHelper
const global = {
    mocks: {
        $t: (globalThis as any).$t,
        formatDateTime: Formatter.dateTime.bind(Formatter),
    },
    components: { STList, STListItem, STNavigationBar },
    directives: { color: ColorDirective },
    provide: {
        $context: { organization: Organization.create({ name: 'Voorbeeldvereniging' }) },
    },
};

function createEmail({ subject, createdAt, sentAt }: { subject: string; createdAt: Date; sentAt: Date }) {
    return EmailWithRecipients.create({
        subject,
        status: EmailStatus.Sent,
        fromName: 'Secretariaat',
        fromAddress: 'secretariaat@voorbeeld.test',
        createdAt,
        sentAt,
    });
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00Z') });
});

afterEach(() => {
    vi.useRealTimers();
});

test('An email is listed under the month it was sent in', async () => {
    emails.list = [
        createEmail({ subject: 'Kerstfeest', createdAt: new Date('2026-12-02T10:00:00Z'), sentAt: new Date('2026-12-05T10:00:00Z') }),
        createEmail({ subject: 'Winterweekend', createdAt: new Date('2026-11-28T10:00:00Z'), sentAt: new Date('2026-12-03T10:00:00Z') }),
        createEmail({ subject: 'Lidgeld', createdAt: new Date('2026-12-01T10:00:00Z'), sentAt: new Date('2026-12-01T10:00:00Z') }),
    ];

    const screen = render(MemberCommunicationView, { global });

    await expect.element(screen.getByText('Lidgeld')).toBeVisible();
    const headings = [...screen.container.querySelectorAll('h2')].map(h => h.textContent);
    expect(headings).toEqual(['December']);
});

test('The sender address is shown when the sender has no name', async () => {
    const email = createEmail({ subject: 'Winterweekend', createdAt: new Date('2026-12-03T10:00:00Z'), sentAt: new Date('2026-12-03T10:00:00Z') });
    email.fromName = null;

    const screen = render(MemberEmailOverview, { props: { email }, global });

    await expect.element(screen.getByRole('definition').filter({ hasText: 'secretariaat@voorbeeld.test' })).toBeVisible();
});
