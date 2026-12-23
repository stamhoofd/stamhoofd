import type { BalanceItemWithPayments } from '@stamhoofd/structures';
import { DetailedReceivableBalance, ReceivableBalance, ReceivableBalanceObject, ReceivableBalanceType } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import ReceivableBalanceBox from './ReceivableBalanceBox.vue';

function renderBox(objectType: ReceivableBalanceType) {
    const item = ReceivableBalance.create({
        objectType,
        object: ReceivableBalanceObject.create({ id: 'debtor-id', name: 'Test debtor' }),
        organizationId: 'org',
    });
    const present = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockResolvedValue({ data: DetailedReceivableBalance.create(item) });

    render(ReceivableBalanceBox, {
        props: { item },
        global: {
            components: { STList, STListItem },
            provide: {
                $context: {
                    authenticatedServer: { request },
                    organization: null,
                    auth: {
                        hasAccessRight: () => true,
                        canManagePayments: () => true,
                    },
                },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: present,
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    $isMobile: false,
                } as any,
            },
            directives: {
                tooltip: {},
                copyable: {},
            },
        },
    });
    return { present };
}

/** The balance item the edit view is opened with, through the navigation controller and the async wrapper. */
async function createdBalanceItem(present: ReturnType<typeof vi.fn>): Promise<BalanceItemWithPayments> {
    const navigationController = present.mock.calls[0][0].components[0];
    const inner = await navigationController.properties.root.properties.promise();

    return inner.properties.balanceItem;
}

async function addBalanceItem(objectType: ReceivableBalanceType) {
    const { present } = renderBox(objectType);

    await expect.poll(() => document.querySelector('button')).not.toBeNull();
    await userEvent.click(document.querySelector('button')!);

    expect(present).toHaveBeenCalledTimes(1);
    return await createdBalanceItem(present);
}

test('a new item for an account without members is linked to that user', async () => {
    const balanceItem = await addBalanceItem(ReceivableBalanceType.userWithoutMembers);

    expect(balanceItem.userId).toBe('debtor-id');
    expect(balanceItem.memberId).toBeNull();
    expect(balanceItem.payingOrganizationId).toBeNull();
});

test('a new item for a member is linked to that member', async () => {
    const balanceItem = await addBalanceItem(ReceivableBalanceType.member);

    expect(balanceItem.memberId).toBe('debtor-id');
    expect(balanceItem.userId).toBeNull();
});
