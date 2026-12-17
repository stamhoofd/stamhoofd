import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STConditionList from './STConditionList.vue';
import STFilterPill from './STFilterPill.vue';

type ListProps = InstanceType<typeof STConditionList>['$props'];

const names = ['Leeftijdsgroep', 'Leeftijd', 'Allergieën', 'Openstaand bedrag'];

function renderList(props: ListProps, count = names.length, width = 900, pillProps: Record<string, unknown> = {}) {
    return render(() => h('div', { style: `width: ${width}px` }, [
        h(STConditionList, props, () => names.slice(0, count).map(name => h(STFilterPill, { key: name, icon: 'group', name, operator: 'is', value: 'Welpen', ...pillProps }))),
    ]));
}

function rows(container: HTMLElement) {
    return [...container.querySelectorAll<HTMLElement>('.condition')].map(row => ({
        row,
        connector: row.querySelector<HTMLElement>('.connector, .mode'),
        pill: row.querySelector<HTMLElement>('.st-filter-pill, .add-button')!,
    }));
}

function connectors(container: HTMLElement) {
    return rows(container).map(({ connector }) => {
        if (!connector) {
            return null;
        }
        const select = connector.querySelector('select');
        return select ? `select:${select.value}` : connector.textContent!.trim();
    });
}

test('shows the en/of choice before the second condition and repeats the word after it', () => {
    const { container } = renderList({ variant: 'popover', mode: 'or' });

    // The last row is the add button, which repeats the word in a popover
    expect(connectors(container)).toEqual([null, 'select:or', 'of', 'of', 'of']);
    expect(container.querySelector('select')!.getAttribute('aria-label')).toBeTruthy();
});

test('updates the mode when another word is chosen', async () => {
    const onUpdate = vi.fn();
    const screen = renderList({ 'variant': 'popover', 'mode': 'and', 'onUpdate:mode': onUpdate });
    const select = screen.container.querySelector('select')!;

    expect(connectors(screen.container)).toEqual([null, 'select:and', 'en', 'en', 'en']);

    select.value = 'or';
    select.dispatchEvent(new Event('change'));
    expect(onUpdate).toHaveBeenCalledWith('or');
});

test('shows no word with a single condition', () => {
    const { container } = renderList({ variant: 'popover' }, 1);

    expect(connectors(container)).toEqual([null, null]);
});

test('emits add with the clicked button and uses the given label', () => {
    const targets: (EventTarget | null)[] = [];
    const onAdd = vi.fn((event: MouseEvent) => targets.push(event.currentTarget));
    const { container } = renderList({ variant: 'embedded', addLabel: 'Voorwaarde', onAdd });
    const add = container.querySelector<HTMLElement>('.add-button')!;

    expect(add.textContent!.trim()).toBe('Voorwaarde');
    add.click();
    expect(onAdd).toHaveBeenCalledOnce();
    expect(targets).toEqual([add]);
});

test('puts the conditions of an embedded list side by side, without a word before the add button', () => {
    setTestDevice({ platform: 'web', phone: false, width: 1280 });
    const { container } = renderList({ variant: 'embedded' }, 2);
    const list = container.querySelector('.st-condition-list')!.getBoundingClientRect();
    const [first, second, add] = rows(container).map(({ pill }) => pill.getBoundingClientRect());

    expect(connectors(container)).toEqual([null, 'select:and', null]);
    expect(first.left).toBe(list.left);
    expect(second.top).toBe(first.top);
    expect(add.top).toBe(first.top);
    expect(second.left).toBeGreaterThan(first.right);
    expect(first.height).toBe(28);
});

test('stacks an embedded list on a phone with full-width pills that line up after the words', () => {
    setTestDevice({ platform: 'iOS', phone: true, width: 390 });
    const { container } = renderList({ variant: 'embedded' }, 4, 360);
    const list = container.querySelector('.st-condition-list')!.getBoundingClientRect();
    const pills = rows(container).slice(0, 4).map(({ pill }) => pill.getBoundingClientRect());

    expect(connectors(container)).toEqual([null, 'select:and', 'en', 'en', null]);
    expect(pills[0].left).toBe(list.left);
    expect(pills.every(pill => pill.right === list.right && pill.height === 40)).toBe(true);
    expect(pills.slice(1).every(pill => pill.left === pills[1].left)).toBe(true);
    expect(pills[1].left).toBeGreaterThan(pills[0].left);
    expect(pills[1].top).toBeGreaterThan(pills[0].top);
});

test('shows the list variant without en/of, with a title and “Wissen”', () => {
    const onClear = vi.fn();
    const { container } = renderList({ variant: 'list', title: 'Actieve filters', onClear });
    const list = container.querySelector('.st-condition-list')!;
    const pills = rows(container).slice(0, 4).map(({ pill }) => pill.getBoundingClientRect());

    expect(connectors(container)).toEqual([null, null, null, null, null]);
    expect(list.querySelector('h2')!.textContent!.trim()).toBe('Actieve filters');
    expect(document.getElementById(list.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Actieve filters');
    expect(pills.every(pill => pill.left === pills[0].left && pill.height === 40)).toBe(true);

    const clear = list.querySelector<HTMLElement>('.clear-button')!;
    expect(clear.textContent!.trim()).toBe('Wissen');
    clear.click();
    expect(onClear).toHaveBeenCalledOnce();
});

test('labels the list variant with its default title and hides “Wissen” without filters', () => {
    const { container } = renderList({ variant: 'list' }, 0);
    const list = container.querySelector('.st-condition-list')!;
    const title = list.querySelector('h2')!;

    expect(title.textContent!.trim()).toBe('Filters');
    expect(list.getAttribute('aria-labelledby')).toBe(title.id);
    expect(list.querySelector('.clear-button')).toBeNull();
    expect(list.querySelector('.add-button')!.textContent!.trim()).toBe('Filter');
});

test('labels the other variants as conditions, also with a title', () => {
    const { container } = renderList({ variant: 'popover', title: 'Actieve filters' });
    const list = container.querySelector('.st-condition-list')!;

    expect(list.getAttribute('aria-label')).toBe('Voorwaarden van de filter');
    expect(list.querySelector('h2')).toBeNull();
});

test('lets a pill keep its own size and width', () => {
    const { container } = renderList({ variant: 'list' }, 1, 360, { size: 'small', width: 'auto' });
    const pill = container.querySelector('.st-filter-pill')!;

    expect(pill.getAttribute('data-size')).toBe('small');
    expect(pill.getAttribute('data-width')).toBe('auto');
});

test('keeps a pill outside a condition list medium and as wide as its content', () => {
    const { container } = render(STFilterPill, { props: { icon: 'group', name: 'Leeftijdsgroep', operator: 'is', value: 'Welpen' } });
    const pill = container.querySelector('.st-filter-pill')!;

    expect(pill.getAttribute('data-size')).toBe('medium');
    expect(pill.getAttribute('data-width')).toBe('auto');
});
