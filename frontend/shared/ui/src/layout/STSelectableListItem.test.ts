import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STSelectableListItem from './STSelectableListItem.vue';

test('keeps selection, range, context and row activation separate', async () => {
    const change = vi.fn();
    const onRange = vi.fn();
    const onClick = vi.fn();
    const onContextmenu = vi.fn();
    const screen = render(STSelectableListItem, {
        props: {
            'label': 'Acties',
            'tooltip': 'Lotte #1047',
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
    checkbox.element().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
    expect(onRange).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledExactlyOnceWith(true);
    expect(onClick).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: 'Acties' });
    await expect.element(button).toHaveAttribute('title', 'Lotte #1047');
    button.element().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(onContextmenu).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
    await button.click();
    expect(onClick).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledExactlyOnceWith(true);
});

test.each(['ctrlKey', 'metaKey'])('toggles once with %s and keeps the row inactive', async (modifier) => {
    const selected = ref(false);
    const update = vi.fn((value: boolean) => {
        selected.value = value;
    });
    const onRange = vi.fn();
    const onClick = vi.fn();
    const screen = render(() => h(STSelectableListItem, {
        'label': 'Acties',
        'selectionLabel': 'Selecteer rij',
        'selected': selected.value,
        'onUpdate:selected': update,
        onRange,
        onClick,
    }, () => 'Lotte'));
    const checkbox = screen.getByRole('checkbox');
    checkbox.element().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [modifier]: true }));
    await expect.element(checkbox).toBeChecked();
    expect(update).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
    expect(onRange).not.toHaveBeenCalled();
});
