import { ContextMenu } from '@stamhoofd/components/overlays/ContextMenu.ts';
import { Category, PrivateWebshop, TranslatedString } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import CategoryRow from './CategoryRow.vue';

afterEach(() => {
    vi.restoreAllMocks();
});

function renderRow(props: { category: Category; webshop: PrivateWebshop }) {
    const present = vi.fn().mockResolvedValue(undefined);
    const show = vi.spyOn(ContextMenu.prototype, 'show').mockImplementation(async function (this: ContextMenu) {
        return this;
    });

    render(CategoryRow, {
        props,
        global: {
            provide: {
                reactive_navigation_present: present,
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    $isMobile: false,
                    $isPhone: false,
                    $isIOS: false,
                    $isAndroid: false,
                } as any,
            },
            directives: {
                tooltip: {},
                longPress: {},
            },
        },
    });
    return { present, show };
}

test('the more button opens the context menu at the button without opening the category', async () => {
    const category = Category.create({ name: TranslatedString.create('Hoofdgerechten') });
    const { present, show } = renderRow({ category, webshop: PrivateWebshop.create({ categories: [category] }) });

    const button = page.getByLabelText($t('%GZ'));
    await button.click();

    expect(show).toHaveBeenCalledTimes(1);
    expect(show.mock.calls[0][0].button).toBe(button.element());
    expect(show.mock.calls[0][0].clickEvent).toBeUndefined();
    expect(present).not.toHaveBeenCalled();
});
