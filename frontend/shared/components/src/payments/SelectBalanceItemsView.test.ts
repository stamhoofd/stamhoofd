import { SimpleError } from '@stamhoofd/common-errors';
import { BalanceItem, BalanceItemType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import Checkbox from '../inputs/Checkbox.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import SaveView from '../navigation/SaveView.vue';
import SelectBalanceItemsView from './SelectBalanceItemsView.vue';

function renderView(saveHandler: () => Promise<void>) {
    const items = [
        BalanceItem.create({ type: BalanceItemType.Other, name: 'Lidgeld', amount: 1, unitPrice: 40_00_00 }),
        BalanceItem.create({ type: BalanceItemType.Other, name: 'Kamp', amount: 1, unitPrice: 120_00_00 }),
    ];

    render(SelectBalanceItemsView, {
        props: { title: 'Wat wil je nu betalen?', saveText: 'Betalen', items, isPayable: true, saveHandler },
        global: {
            components: { Checkbox, SaveView, STErrorsDefault, STList, STListItem },
            provide: {
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_show: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    $isMobile: false,
                    $isPhone: false,
                    $isIOS: false,
                    $isAndroid: false,
                    formatPrice: Formatter.price.bind(Formatter),
                    formatFloat: Formatter.float.bind(Formatter),
                    formatDate: Formatter.date.bind(Formatter),
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });
}

test('the save button works again after the save handler failed', async () => {
    const saveHandler = vi.fn().mockRejectedValue(new SimpleError({ code: 'failed', message: 'Er ging iets mis' }));
    renderView(saveHandler);

    const button = page.getByTestId('save-button');
    await button.click();

    await expect.element(page.getByText('Er ging iets mis')).toBeVisible();
    expect(document.querySelector('button[type=submit][aria-busy=true]')).toBeNull();

    await button.click();
    await vi.waitFor(() => expect(saveHandler).toHaveBeenCalledTimes(2));
});
