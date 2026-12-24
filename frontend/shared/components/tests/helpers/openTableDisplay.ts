import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import type { SortItemDirection } from '@stamhoofd/structures';
import { expect, vi } from 'vitest';
import { page } from 'vitest/browser';
import { defineComponent, h, ref, shallowRef } from 'vue';
import { useContext } from '../../src/hooks/useContext';
import type { Column } from '../../src/tables/classes/Column';
import { useTableViewPreferences } from '../../src/tables/hooks/useTableViewPreferences';
import TableDisplayButton from '../../src/tables/TableDisplayButton.vue';
import { renderInModalStack } from './openFilterSheet';

/** Opens the display settings with the button of a table that was opened from another view, so it has a view to go back to. */
export async function openTableDisplay<T>({ mobile = false, ...table }: {
    columns: Column<T, any>[];
    listFields: Column<T, any>[];
    sortBy: Column<T, any>;
    sortDirection: SortItemDirection;
    mobile?: boolean;
}) {
    vi.spyOn(Storage.keyValue, 'getItem').mockResolvedValue(null);
    vi.spyOn(Storage.keyValue, 'setItem').mockResolvedValue(undefined);
    const sortBy = shallowRef(table.sortBy);
    const sortDirection = shallowRef(table.sortDirection);
    const onSort = vi.fn((column: Column<T, any>, direction: SortItemDirection) => {
        sortBy.value = column;
        sortDirection.value = direction;
    });
    const Table = defineComponent({
        setup() {
            useContext().value.platform.config.featureFlags.push('table-list-view');
            const preferences = useTableViewPreferences(crypto.randomUUID(), table.listFields, ref(mobile), { 'list-row': () => [] });
            return () => h(TableDisplayButton<T>, {
                columns: table.columns, listFields: table.listFields, mobile, preferences, hasListRow: true,
                sortBy: sortBy.value, sortDirection: sortDirection.value, onSort,
            });
        },
    });
    const Previous = defineComponent({ render: () => h('p', 'Vorige pagina') });
    await renderInModalStack(new ComponentWithProperties(NavigationController, {
        initialComponents: [new ComponentWithProperties(Previous), new ComponentWithProperties(Table)],
    }), { phone: mobile });

    const trigger = page.getByRole('button', { name: 'Weergave' });
    const menu = page.getByRole('listbox', { name: 'Weergave' });
    await trigger.click();
    await expect.element(menu).toBeVisible();
    return { trigger, menu, onSort };
}
