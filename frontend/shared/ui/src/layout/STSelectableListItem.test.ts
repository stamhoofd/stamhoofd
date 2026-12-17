import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STSelectableListItem from './STSelectableListItem.vue';

test('keeps selection, range, context and row activation separate', async () => {
    const change = vi.fn();
    const onRange = vi.fn();
    const onClick = vi.fn();
    const onContextmenu = vi.fn();
    const screen = render(STSelectableListItem, {
        props: {
            'label': 'Acties',
            'selectionLabel': 'Selecteer rij',
            'selected': false,
            'onUpdate:selected': change,
            onRange,
            onClick,
            onContextmenu,
        },
        slots: { default: 'Lotte' },
    });
    const checkbox = screen.getByRole('checkbox', { name: 'Selecteer rij' });
    await checkbox.click();
    expect(change).toHaveBeenCalledWith(true);
    checkbox.element().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
    expect(onRange).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: 'Acties' });
    button.element().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(onContextmenu).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
    await button.click();
    expect(onClick).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledOnce();
});
