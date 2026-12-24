import { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import TableActionsContextMenu from '@stamhoofd/components/tables/TableActionsContextMenu.vue';
import { useTableSelection, VisibleRow } from '@stamhoofd/components/tables/useTableSelection';
import { PrivateDiscountCode } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { createApp, reactive, ref } from 'vue';
import { DiscountCodeActionBuilder } from './DiscountCodeActionBuilder';

function useDiscountCodeTable() {
    const codes = ['SPONSOR', 'FRIENDS'].map(code => PrivateDiscountCode.create({ code }));
    const objectFetcher = { fetch: async () => ({ results: codes }), fetchCount: async () => codes.length };
    const table = reactive<object>(new TableObjectFetcher<PrivateDiscountCode>({ objectFetcher })) as TableObjectFetcher<PrivateDiscountCode>;
    table.objects = codes;
    table.totalFilteredCount = codes.length;

    const builder = new DiscountCodeActionBuilder({ objectFetcher } as unknown as ConstructorParameters<typeof DiscountCodeActionBuilder>[0]);
    const deleteCodes = vi.spyOn(builder, 'deleteDiscountCodes').mockResolvedValue();
    const actions = builder.getActions();

    const present = vi.fn();
    let selection!: ReturnType<typeof useTableSelection<PrivateDiscountCode>>;
    const app = createApp({
        setup() {
            selection = useTableSelection({ tableObjectFetcher: table, actions }, ref(false), ref(true), vi.fn());
            return () => null;
        },
    });
    app.provide('reactive_navigation_present', present);
    app.mount(document.createElement('div'));
    onTestFinished(() => {
        app.unmount();
        table.destroy();
    });

    const closeMenu = vi.fn().mockResolvedValue(undefined);
    const renderMenu = (props: object, $isMobile = false) => render(TableActionsContextMenu, {
        props: { actions, ...props },
        global: {
            config: { globalProperties: { $t, STAMHOOFD, $isMobile } as any },
            provide: { reactive_navigation_pop: closeMenu },
        },
    });
    return { closeMenu, codes, deleteCodes, present, renderMenu, selection };
}

const deleteButton = page.getByRole('button', { name: 'Verwijderen', exact: true });
const exportButton = page.getByRole('button', { name: 'Exporteer naar Excel', exact: true });

test('cannot delete discount codes when nothing is selected', async () => {
    const { closeMenu, deleteCodes, renderMenu, selection } = useDiscountCodeTable();
    renderMenu({ ...await selection.buildMenuSelection() });

    await expect.element(deleteButton).toHaveClass('disabled');
    await expect.element(exportButton).not.toHaveClass('disabled');
    (deleteButton.element() as HTMLElement).click();
    // The menu closes after it handled the click
    await expect.poll(() => closeMenu.mock.calls.length).toBe(1);
    expect(deleteCodes).not.toHaveBeenCalled();
});

test('hides the delete action on mobile when nothing is selected', async () => {
    const { renderMenu, selection } = useDiscountCodeTable();
    renderMenu({ ...await selection.buildMenuSelection() }, true);

    await expect.element(exportButton).toBeInTheDocument();
    expect(deleteButton.query()).toBeNull();
});

test('deletes all discount codes after selecting all', async () => {
    const { codes, deleteCodes, renderMenu, selection } = useDiscountCodeTable();
    selection.isAllSelected.value = true;
    renderMenu({ ...await selection.buildMenuSelection() });

    await deleteButton.click();
    await expect.poll(() => deleteCodes.mock.calls).toEqual([[codes]]);
});

test('deletes only the right-clicked discount code when nothing is selected', async () => {
    const { codes, deleteCodes, present, renderMenu, selection } = useDiscountCodeTable();
    const row = new VisibleRow<PrivateDiscountCode>();
    row.value = codes[1];
    row.currentIndex = 1;
    await selection.onRightClickRow(row, new MouseEvent('contextmenu'));
    renderMenu(present.mock.calls[0][0].components[0].properties);

    await deleteButton.click();
    await expect.poll(() => deleteCodes.mock.calls).toEqual([[[codes[1]]]]);
});
