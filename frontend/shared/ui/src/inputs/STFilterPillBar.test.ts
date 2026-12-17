import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STFilterPill from './STFilterPill.vue';
import STFilterPillBar from './STFilterPillBar.vue';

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

function addButton(container: HTMLElement) {
    return container.querySelector<HTMLElement>('button[aria-label="Filter toevoegen"]')!;
}

function clearButton(container: HTMLElement) {
    return [...container.querySelectorAll<HTMLElement>('button')].find(button => button.textContent!.trim() === 'Wissen')!;
}

function parts(container: HTMLElement) {
    return {
        pills: [...container.querySelectorAll('.st-filter-pill')].map(pill => pill.getBoundingClientRect()),
        add: addButton(container).getBoundingClientRect(),
        clear: clearButton(container).getBoundingClientRect(),
        bar: container.querySelector('.st-filter-pill-bar')!.getBoundingClientRect(),
    };
}

test('emits add and clear with the clicked button', () => {
    const targets: (EventTarget | null)[] = [];
    const onAdd = vi.fn((event: MouseEvent) => targets.push(event.currentTarget));
    const onClear = vi.fn((event: MouseEvent) => targets.push(event.currentTarget));
    const { container } = renderBar(1, 800, { onAdd, onClear });
    const add = addButton(container);
    const clear = clearButton(container);

    add.click();
    expect(onAdd).toHaveBeenCalledOnce();
    expect(onClear).not.toHaveBeenCalled();

    clear.click();
    expect(onClear).toHaveBeenCalledOnce();
    expect(targets).toEqual([add, clear]);
    expect(add.getAttribute('aria-label')).toBeTruthy();
    expect(clear.textContent!.trim()).toBe('Wissen');
});

test('puts the add button after the last pill and “Wissen” at the end of the line, vertically centered', () => {
    const { container } = renderBar(2, 900);
    const { pills, add, clear, bar } = parts(container);
    const center = (rect: DOMRect) => rect.top + rect.height / 2;

    expect(pills[1].top).toBe(pills[0].top);
    expect(add.left).toBe(pills[1].right + 6);
    expect(clear.right).toBe(bar.right);
    expect(center(add)).toBe(center(pills[1]));
    expect(center(clear)).toBe(center(pills[1]));
});

test('wraps pills to the next line and keeps “Wissen” on the last line', () => {
    const { container } = renderBar(5, 500);
    const { pills, add, clear, bar } = parts(container);
    const last = pills[pills.length - 1];

    expect(last.top).toBeGreaterThan(pills[0].top);
    expect(pills.every(pill => pill.right <= bar.right)).toBe(true);
    const center = (rect: DOMRect) => rect.top + rect.height / 2;
    expect(center(add)).toBe(center(last));
    expect(center(clear)).toBe(center(last));
    expect(clear.right).toBe(bar.right);
});
