import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { Option, OptionMenu, Product, TranslatedString } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import EditOptionMenuView from './EditOptionMenuView.vue';

function renderNewOptionMenu(optionMenu: OptionMenu) {
    const saveHandler = vi.fn();

    render(EditOptionMenuView, {
        props: {
            product: Product.create({ name: TranslatedString.create('Hamburger'), optionMenus: [optionMenu] }),
            optionMenu,
            isNew: true,
            saveHandler,
        },
        global: {
            components: { STErrorsDefault, STInputBox, STList, STListItem, Checkbox },
            provide: {
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                    $isMobile: false,
                    $isPhone: false,
                    formatPriceChange: Formatter.priceChange.bind(Formatter),
                } as any,
            },
            directives: {
                autofocus: {},
                tooltip: {},
                longPress: {},
            },
        },
    });

    return saveHandler;
}

const saveButton = () => document.querySelector('[data-testid="save-button"]') as HTMLButtonElement;

test('a new choice menu with a nameless option is not saved', async () => {
    const saveHandler = renderNewOptionMenu(OptionMenu.create({}));

    await userEvent.click(saveButton());

    await vi.waitFor(() => expect(document.querySelector('[data-testid="save-view"]')?.textContent).toContain($t('%aOE')));
    expect(saveHandler).not.toHaveBeenCalled();
});

test('a new choice menu with named options is saved', async () => {
    const saveHandler = renderNewOptionMenu(OptionMenu.create({ options: [Option.create({ name: TranslatedString.create('Ketchup') })] }));

    await userEvent.click(saveButton());

    await vi.waitFor(() => expect(saveHandler).toHaveBeenCalledTimes(1));
});
