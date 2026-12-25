import type { Column } from '#tables/classes/Column.ts';
import { TableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import ModernTableView from '#tables/ModernTableView.vue';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { BalanceItemWithPayments, Platform, PlatformMembership, PlatformMembershipMemberDetails, PlatformMembershipOrganizationDetails, UserWithMembers, Version } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, nextTick, reactive } from 'vue';
import { useGetPlatformMembershipColumns } from './PlatformMembershipColumns';

const configurationId = 'platform-memberships-test';
const storageKey = 'column-configuration-' + configurationId;

afterEach(async () => {
    await Storage.keyValue.removeItem(storageKey);
});

async function openTable({ balanceItem = null, balanceItemId = balanceItem?.id ?? null }: { balanceItem?: BalanceItemWithPayments | null; balanceItemId?: string | null } = {}) {
    await page.viewport(1200, 800);
    const platform = Platform.create({});
    const membership = PlatformMembership.create({
        memberId: 'member',
        membershipTypeId: 'type',
        organizationId: 'organization',
        periodId: 'period',
        member: PlatformMembershipMemberDetails.create({ firstName: 'Anne', lastName: 'Peeters', memberNumber: '0012' }),
        balanceItem,
        balanceItemId,
        organization: PlatformMembershipOrganizationDetails.create({ name: 'Scouts', uri: 'scouts' }),
    });
    const tableObjectFetcher = reactive(new TableObjectFetcher<PlatformMembership>({
        objectFetcher: {
            fetch: async () => ({ results: [membership] }),
            fetchCount: async () => 1,
        },
    })) as unknown as TableObjectFetcher<PlatformMembership>;
    const present = vi.fn();
    const result = render(defineComponent({
        setup() {
            const allColumns = useGetPlatformMembershipColumns();
            return () => h(ModernTableView<PlatformMembership>, { title: 'Memberships', columnConfigurationId: configurationId, allColumns, tableObjectFetcher });
        },
    }), {
        global: {
            provide: {
                $context: {
                    platform,
                    organization: null,
                    auth: new ContextPermissions(UserWithMembers.create({ email: 'test@example.com' }), null, platform),
                },
                reactive_navigation_present: present,
                navigation_currentComponent: new ComponentWithProperties(ModernTableView<PlatformMembership>, {}),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: { template: '<nav><slot name="right" /></nav>' } },
        },
    });
    const table = document.querySelector<HTMLElement>('.table-with-columns')!;
    await expect.poll(() => table.querySelector('.table-row')?.textContent).toContain('Peeters');

    function visibleColumns() {
        return [...table.querySelectorAll('.table-head .columns > div')].map(column => column.textContent?.trim());
    }

    async function toggleColumn(name: string) {
        table.querySelector('.table-head')!.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true }));
        const columns: Column<PlatformMembership, unknown>[] = present.mock.calls.at(-1)![0].components[0].properties.columns;
        const column = columns.find(c => c.name === name)!;
        column.enabled = !column.enabled;
        await nextTick();
    }
    return { result, visibleColumns, toggleColumn };
}

test.each([
    { memberNumber: 'hidden', toggled: ['Einddatum'] },
    { memberNumber: 'visible', toggled: ['Einddatum', 'Lidnummer'] },
])('restores the chosen columns with a $memberNumber member number', async ({ toggled }) => {
    const { result, visibleColumns, toggleColumn } = await openTable();
    const initial = visibleColumns();
    expect(initial).toContain('Einddatum');
    expect(initial).not.toContain('Lidnummer');
    for (const name of toggled) {
        await toggleColumn(name);
    }
    const chosen = visibleColumns();
    expect(chosen).not.toContain('Einddatum');
    expect(chosen.includes('Lidnummer')).toBe(toggled.includes('Lidnummer'));
    await result.unmount();

    const reopened = await openTable();
    await expect.poll(() => reopened.visibleColumns()).toEqual(chosen);
});

test('restores the member number from a choice saved when it shared its ID with the name', async () => {
    const columns = ['member.name', 'member.name', 'startDate'].map(id => ({ id, width: 150 }));
    await Storage.keyValue.setItem(storageKey, JSON.stringify({ data: { columns }, version: Version }));
    const { visibleColumns } = await openTable();
    await expect.poll(visibleColumns).toEqual(['Naam lid', 'Lidnummer', 'Startdatum']);
});

test('shows if a membership is charged when the balance item is hidden', async () => {
    await openTable({ balanceItemId: 'balance-item' });
    const row = document.querySelector('.table-with-columns .table-row')!;
    await expect.poll(() => row.textContent).toContain('Aangerekend');
    expect(row.textContent).not.toContain('Nog niet aangerekend');
});

test('shows that a membership is not charged yet', async () => {
    await openTable();
    const row = document.querySelector('.table-with-columns .table-row')!;
    await expect.poll(() => row.textContent).toContain('Nog niet aangerekend');
});

test('shows the charge date when the balance item is visible', async () => {
    await openTable({ balanceItem: BalanceItemWithPayments.create({ createdAt: new Date('2026-10-15T12:00:00Z') }) });
    const row = document.querySelector('.table-with-columns .table-row')!;
    await expect.poll(() => row.textContent).toContain('15/10');
    expect(row.textContent).not.toContain('angerekend');
});
