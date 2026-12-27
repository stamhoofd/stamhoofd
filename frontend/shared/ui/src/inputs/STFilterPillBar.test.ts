import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STFilterPill from './STFilterPill.vue';
import STFilterPillBar from './STFilterPillBar.vue';
import STFilterPillBarSection from './STFilterPillBarSection.vue';

function renderBar(count: number, width: number, listeners: { onAdd?: (event: MouseEvent) => void; onClear?: (event: MouseEvent) => void } = {}) {
    return render(() => h('div', { style: `width: ${width}px` }, [
        h(STFilterPillBar, listeners, () => Array.from({ length: count }, (_, index) => h(STFilterPill, {
            icon: 'group',
            name: `Leeftijdsgroep ${index + 1}`,
            operator: 'is',
            value: 'Welpen',
        }))),
    ]));
}

type Screen = ReturnType<typeof renderBar>;

function addButton(screen: Screen) {
    return screen.getByRole('button', { name: 'Filter toevoegen' }).element() as HTMLElement;
}

function clearButton(screen: Screen) {
    return screen.getByRole('button', { name: 'Wissen' }).element() as HTMLElement;
}

function parts(screen: Screen) {
    return {
        pills: [...screen.container.querySelectorAll('.st-filter-pill')].map(pill => pill.getBoundingClientRect()),
        add: addButton(screen).getBoundingClientRect(),
        clear: clearButton(screen).getBoundingClientRect(),
        bar: screen.container.querySelector('.st-filter-pill-bar')!.getBoundingClientRect(),
    };
}

function center(rect: DOMRect) {
    return rect.top + rect.height / 2;
}

test('emits add and clear with the clicked button', () => {
    const targets: (EventTarget | null)[] = [];
    const onAdd = vi.fn((event: MouseEvent) => targets.push(event.currentTarget));
    const onClear = vi.fn((event: MouseEvent) => targets.push(event.currentTarget));
    const screen = renderBar(1, 800, { onAdd, onClear });
    const add = addButton(screen);
    const clear = clearButton(screen);

    add.click();
    expect(onAdd).toHaveBeenCalledOnce();
    expect(onClear).not.toHaveBeenCalled();

    clear.click();
    expect(onClear).toHaveBeenCalledOnce();
    expect(targets).toEqual([add, clear]);
});

test('puts the add button after the last pill and “Wissen” at the end of the line, vertically centered', () => {
    const screen = renderBar(2, 900);
    const { pills, add, clear, bar } = parts(screen);

    expect(pills[1].top).toBe(pills[0].top);
    expect(add.left).toBe(pills[1].right + 10);
    expect(clear.right).toBe(bar.right);
    expect(center(add)).toBe(center(pills[1]));
    expect(center(clear)).toBe(center(pills[1]));
    expect(bar.height).toBe(28);
});

test('keeps the touch area of the buttons off the last pill and off each other', () => {
    // Without room on the line, “Wissen” follows the add button directly
    const screen = renderBar(1, 420);
    const { pills, add, clear } = parts(screen);

    expect(center(clear)).toBe(center(add));
    expect(add.left - pills[0].right).toBeGreaterThanOrEqual(10);
    expect(clear.left - add.right).toBeGreaterThanOrEqual(20);
});

test('wraps pills to the next line and keeps “Wissen” on the last line', () => {
    const screen = renderBar(5, 500);
    const { pills, add, clear, bar } = parts(screen);
    const last = pills[pills.length - 1];

    expect(last.top).toBeGreaterThan(pills[0].top);
    expect(pills.every(pill => pill.right <= bar.right)).toBe(true);
    expect(center(add)).toBe(center(last));
    expect(center(clear)).toBe(center(last));
    expect(clear.right).toBe(bar.right);
    expect(last.top - pills[pills.length - 2].bottom).toBe(8);
    expect(bar.bottom).toBe(last.bottom);
});

test('wraps the add button and “Wissen” together, so “Wissen” is never alone on a line', async () => {
    for (let width = 300; width <= 700; width += 5) {
        const screen = renderBar(3, width);
        const { pills, add, clear, bar } = parts(screen);
        const last = pills[pills.length - 1];

        expect(center(clear), `width ${width}`).toBe(center(add));
        expect(clear.right, `width ${width}`).toBe(bar.right);
        // On the line of the last pill, or both on the next line with the add button at the start
        expect(center(add) === center(last) || add.left - bar.left <= 10, `width ${width}`).toBe(true);
        await screen.unmount();
    }
});

test('shows the add button without “Wissen” when it is not clearable', () => {
    const screen = render(() => h(STFilterPillBar, { clearable: false }, () => h(STFilterPill, { name: 'Werkjaar', operator: 'is', value: '2026 - 2027' })));

    expect(screen.getByRole('button', { name: 'Filter toevoegen' }).query()).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Wissen' }).query()).toBeNull();
});

test('read-only: shows only the pills, without + and Wissen', () => {
    const screen = render(() => h(STFilterPillBar, { readonly: true }, () => [
        h(STFilterPillBarSection, () => [
            h(STFilterPill, { size: 'small', readonly: true, icon: 'history', name: 'Leeftijd', operator: '≥', value: '18' }),
        ]),
    ]));

    expect(screen.container.querySelector('.st-filter-pill')).not.toBeNull();
    expect(screen.container.querySelectorAll('button')).toHaveLength(0);
    expect(screen.container.querySelector('[role="group"]')).toBeNull();
});

test('read-only: keeps more space between sections than between the pills of a section', () => {
    const pill = (name: string) => h(STFilterPill, { size: 'small', readonly: true, name, operator: '≥', value: '18' });
    const screen = render(() => h('div', { style: 'width: 900px' }, [
        h(STFilterPillBar, { readonly: true }, () => [
            h(STFilterPillBarSection, () => [pill('Leeftijd'), pill('Lengte')]),
            h(STFilterPillBarSection, () => [pill('Gewicht')]),
        ]),
    ]));
    const [first, second, third] = [...screen.container.querySelectorAll('.st-filter-pill')].map(element => element.getBoundingClientRect());

    expect(second.left - first.right).toBe(6);
    expect(third.left - second.right).toBe(16);
    expect(third.top).toBe(first.top);
});

test('read-only: a section that does not fit starts on the next line without extra space', () => {
    const pill = (name: string) => h(STFilterPill, { size: 'small', readonly: true, name, operator: '≥', value: '18' });
    const screen = render(() => h('div', { style: 'width: 260px' }, [
        h(STFilterPillBar, { readonly: true }, () => [
            h(STFilterPillBarSection, () => [pill('Leeftijd')]),
            h(STFilterPillBarSection, () => [pill('Een heel lange naam')]),
        ]),
    ]));
    const [first, second] = [...screen.container.querySelectorAll('.st-filter-pill')].map(element => element.getBoundingClientRect());

    expect(second.top - first.bottom).toBe(8);
    expect(second.left).toBe(first.left);
});
