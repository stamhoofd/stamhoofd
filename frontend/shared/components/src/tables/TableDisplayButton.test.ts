import { Column } from '#tables/classes/Column';
import { SortItemDirection } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { ref } from 'vue';
import TableDisplayButton from './TableDisplayButton.vue';
import { openTableDisplay } from '../../tests/helpers/openTableDisplay';

afterEach(() => {
    vi.restoreAllMocks();
});

async function showMenu(mobile = false) {
    const name = new Column<string, string>({ id: 'name', name: 'Naam', getValue: row => row });
    const status = new Column<string, string>({ id: 'status', name: 'Status', getValue: row => row });
    return await openTableDisplay<string>({ columns: [name], listFields: [status], sortBy: name, sortDirection: SortItemDirection.ASC, mobile });
}

test.each([false, true])('names the display menu without a confirmation or back button (mobile: %s)', async (mobile) => {
    const { trigger, menu } = await showMenu(mobile);
    // Only the bottom sheet has a title, like the filters
    expect(page.getByRole('heading', { name: 'Weergave' }).elements()).toHaveLength(mobile ? 1 : 0);
    if (mobile) {
        expect(page.getByRole('dialog').element().getBoundingClientRect().width).toBe(390);
    }
    for (const name of ['Klaar', 'Terug']) {
        expect(page.getByRole('button', { name }).query()).toBeNull();
    }
    await userEvent.keyboard('{Escape}');
    await expect.element(menu).not.toBeInTheDocument();
    // Escape only closes the menu, the table stays open
    await expect.element(trigger).toBeVisible();
    expect(page.getByText('Vorige pagina').query()).toBeNull();
});

test('says what is different when the default groups are turned off', async () => {
    const status = new Column<string, string>({ id: 'status', name: 'Status', getValue: row => row });
    const grouping = ref<object | null>(null);
    const preferences = { mode: ref('list'), isDefaultGrouping: ref(false), grouping } as any;
    render(TableDisplayButton as any, { props: { columns: [status], listFields: [], preferences, mobile: false, hasListRow: true, sortBy: status, sortDirection: SortItemDirection.ASC }, global: { config: { globalProperties: { $t: (globalThis as any).$t } as any } } });
    const button = page.getByRole('button', { name: 'Weergave' });
    await expect.element(button).toHaveAttribute('aria-description', $t('Niet gegroepeerd'));
    grouping.value = { column: status };
    await expect.element(button).toHaveAttribute('aria-description', $t('%aOp'));
});

test('returns focus after opening without focusing the display button', async () => {
    const { trigger, menu } = await showMenu();
    await userEvent.keyboard('{Escape}');
    await expect.element(menu).not.toBeInTheDocument();
    const button = trigger.element() as HTMLButtonElement;
    button.blur();
    button.click();
    await expect.element(menu).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await expect.element(menu).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
});

test('opens above the mobile list without focusing a field and restores focus on Escape', async () => {
    const { trigger, menu } = await showMenu(true);
    await expect.element(page.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    expect(page.getByRole('radiogroup').query()).toBeNull();
    await expect.element(menu).toHaveFocus();
    const status = page.getByRole('option', { name: 'Status' });
    await status.click();
    await expect.element(status).toHaveAttribute('aria-checked', 'false');
    (page.getByRole('combobox', { name: 'Sorteren op' }).element() as HTMLElement).focus();
    await userEvent.keyboard('{Escape}');
    await expect.element(menu).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
});
