import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import '@stamhoofd/scss/components/inputs.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import { loadLegacyStylesLast } from '../../tests/legacyStyles.ts';
import STConditionList from './STConditionList.vue';
import STDropdown from './STDropdown.vue';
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
        pill: row.querySelector<HTMLElement>('.st-filter-pill, .st-button')!,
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

test('shows the empty hint above the add button only while there are no conditions', async () => {
    const empty = renderList({ variant: 'popover', emptyHint: 'Voeg voorwaarden toe die je met en/of combineert' }, 0);
    const hint = empty.container.querySelector<HTMLElement>('.st-secondary-text')!;
    const add = empty.container.querySelector<HTMLElement>('.st-button')!;

    expect(hint.textContent!.trim()).toBe('Voeg voorwaarden toe die je met en/of combineert');
    expect(hint.getBoundingClientRect().bottom).toBeLessThanOrEqual(add.getBoundingClientRect().top);
    await empty.unmount();

    const { container } = renderList({ variant: 'popover', emptyHint: 'Voeg voorwaarden toe die je met en/of combineert' }, 1);
    expect(container.querySelector('.st-secondary-text')).toBeNull();
});

test('emits add with the clicked button and uses the given label', () => {
    const targets: (EventTarget | null)[] = [];
    const onAdd = vi.fn((event: MouseEvent) => targets.push(event.currentTarget));
    const { container } = renderList({ variant: 'embedded', addLabel: 'Voorwaarde', onAdd });
    const add = container.querySelector<HTMLElement>('.st-button')!;

    expect(add.textContent!.trim()).toBe('Voorwaarde');
    add.click();
    expect(onAdd).toHaveBeenCalledOnce();
    expect(targets).toEqual([add]);
});

test('focuses the add button', () => {
    const list = ref<InstanceType<typeof STConditionList> | null>(null);
    const { container } = render(() => h(STConditionList, { ref: list, variant: 'popover' }, () => []));

    list.value!.focusAdd();
    expect(document.activeElement).toBe(container.querySelector('.st-button'));
});

test('puts the conditions of an embedded list side by side, without a word before the add button', () => {
    setTestDevice({ platform: 'web', phone: false, width: 1280 });
    const { container } = renderList({ variant: 'embedded' }, 2);
    const list = container.querySelector('.st-condition-list')!.getBoundingClientRect();
    const [first, second, add] = rows(container).map(({ pill }) => pill.getBoundingClientRect());

    expect(connectors(container)).toEqual([null, 'select:and', null]);
    expect(first.left).toBe(list.left);
    expect(second.top).toBe(first.top);
    // The add button is taller than a pill and centered on the same line
    expect(Math.abs((add.top + add.height / 2) - (first.top + first.height / 2))).toBeLessThanOrEqual(1);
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
    expect(pills.every(pill => Math.abs(pill.right - list.right) <= 0.5 && pill.height === 40)).toBe(true);
    expect(pills.slice(1).every(pill => Math.abs(pill.left - pills[1].left) <= 0.5)).toBe(true);

    // The dropdown fills the column of the words, up to the pill after it
    const select = container.querySelector('.mode select')!.getBoundingClientRect();
    expect(Math.abs(select.left - list.left)).toBeLessThanOrEqual(0.5);
    expect(pills[1].left - select.right).toBeCloseTo(6, 0);
    expect(pills[1].left).toBeGreaterThan(pills[0].left);
    expect(pills[1].top).toBeGreaterThan(pills[0].top);
});

// The column of the words fits the dropdown, also where it uses 16 px text (phones, iOS)
test.each([
    { device: 'desktop', variant: 'popover', size: 'small', setup: () => setTestDevice({ platform: 'web', phone: false, width: 1280 }) },
    { device: 'iOS phone', variant: 'embedded', size: 'large', setup: () => setTestDevice({ platform: 'iOS', phone: true, width: 390 }) },
    { device: 'iOS tablet', variant: 'popover', size: 'small', setup: () => setTestDevice({ platform: 'iOS', phone: false, width: 1024 }) },
] as const)('gives the dropdown at least its natural width on a $device', ({ variant, size, setup }) => {
    setup();
    const natural = render(() => h('div', { style: 'width: max-content' }, [h(STDropdown, { size, modelValue: 'and' }, () => [h('option', { value: 'and' }, 'en'), h('option', { value: 'or' }, 'of')])]));
    const naturalWidth = natural.container.querySelector('select')!.getBoundingClientRect().width;

    const { container } = renderList({ variant }, 3, 360);
    const select = container.querySelector('.mode select')!.getBoundingClientRect();

    expect(select.width).toBeGreaterThanOrEqual(naturalWidth - 0.5);
});

test('shows the list variant without en/of, with wide pills and without a title or “Wissen”', () => {
    const { container } = renderList({ variant: 'list' }, 4, 360);
    const list = container.querySelector('.st-condition-list')!.getBoundingClientRect();
    const pills = rows(container).slice(0, 4).map(({ pill }) => pill.getBoundingClientRect());

    expect(connectors(container)).toEqual([null, null, null, null, null]);
    expect(pills.every(pill => Math.abs(pill.left - list.left) <= 0.5 && Math.abs(pill.right - list.right) <= 0.5 && pill.height === 40)).toBe(true);
    expect(container.querySelector('h2')).toBeNull();
    expect([...container.querySelectorAll('button')].map(button => button.textContent!.trim()).filter(text => text === 'Wissen')).toEqual([]);
});

test('labels the list with the given label, or as conditions', () => {
    const { container } = renderList({ variant: 'list', label: 'Filters' }, 1);
    expect(container.querySelector('.st-condition-list')!.getAttribute('aria-label')).toBe('Filters');

    const other = renderList({ variant: 'popover' }, 1);
    expect(other.container.querySelector('.st-condition-list')!.getAttribute('aria-label')).toBe('Voorwaarden van de filter');
    expect(other.container.querySelector('.st-button')!.textContent!.trim()).toBe('Filter');
});

test('lets a pill keep its own size and width', () => {
    const { container } = renderList({ variant: 'list' }, 1, 360, { size: 'small', width: 'auto' });
    const pill = container.querySelector('.st-filter-pill')!;

    expect(pill.getAttribute('data-size')).toBe('small');
    expect(pill.getAttribute('data-width')).toBe('auto');
});

test('updates the size of its pills when the variant changes', async () => {
    const screen = render(STConditionList, { props: { variant: 'popover' }, slots: { default: () => h(STFilterPill, { icon: 'group', name: 'Leeftijdsgroep', operator: 'is', value: 'Welpen' }) } });
    const pill = () => screen.container.querySelector('.st-filter-pill')!;

    expect(pill().getAttribute('data-size')).toBe('medium');
    await screen.rerender({ variant: 'list' });
    expect(pill().getAttribute('data-size')).toBe('large');
    expect(pill().getAttribute('data-width')).toBe('full');
});

test.each([
    { variant: 'popover', height: 28 },
    { variant: 'embedded', height: 28 },
    { variant: 'list', height: 40 },
] as const)('gives the add button of a $variant list the height of its pills', ({ variant, height }) => {
    setTestDevice({ platform: 'web', phone: false, width: 1280 });
    const { container } = renderList({ variant }, 2, 360);
    const [pill, , button] = rows(container).map(({ pill }) => pill.getBoundingClientRect());

    expect(pill.height).toBe(height);
    expect(button.height).toBe(height);
});

test.each([
    { device: 'desktop', variant: 'popover', height: 28, setup: () => setTestDevice({ platform: 'web', phone: false, width: 1280 }) },
    { device: 'desktop', variant: 'embedded', height: 28, setup: () => setTestDevice({ platform: 'web', phone: false, width: 1280 }) },
    { device: 'phone', variant: 'popover', height: 28, setup: () => setTestDevice({ platform: 'iOS', phone: true, width: 390 }) },
    { device: 'phone', variant: 'embedded', height: 40, setup: () => setTestDevice({ platform: 'iOS', phone: true, width: 390 }) },
] as const)('gives the dropdown of a $variant list on a $device the height of its pills', ({ variant, height, setup }) => {
    setup();
    const { container } = renderList({ variant }, 2, 360);
    const pill = container.querySelector('.st-filter-pill')!.getBoundingClientRect();
    const select = container.querySelector('.mode select')!;

    expect(pill.height).toBe(height);
    expect(select.getBoundingClientRect().height).toBe(height);
});

test.each(['popover', 'embedded'] as const)('keeps a 16 px font in the dropdown of a %s list on a phone, so iOS does not zoom', (variant) => {
    setTestDevice({ platform: 'iOS', phone: true, width: 390 });
    const { container } = renderList({ variant }, 2, 360);

    expect(parseFloat(getComputedStyle(container.querySelector('.mode select')!).fontSize)).toBe(16);
});

test('gives the pills and the add button the border, radius, background and shadow of the dropdown', () => {
    expect(loadLegacyStylesLast()).toBeGreaterThan(0);
    const { container } = renderList({ variant: 'popover' }, 2);
    const select = getComputedStyle(container.querySelector('.mode select')!);

    for (const element of [container.querySelector('.st-filter-pill')!, container.querySelector('.st-button')!]) {
        const style = getComputedStyle(element);
        for (const property of ['border-top-color', 'border-top-width', 'border-radius', 'background-color', 'box-shadow']) {
            expect(style.getPropertyValue(property), `${element.className} ${property}`).toBe(select.getPropertyValue(property));
        }
    }
});

test('keeps a pill outside a condition list medium and as wide as its content', () => {
    const { container } = render(STFilterPill, { props: { icon: 'group', name: 'Leeftijdsgroep', operator: 'is', value: 'Welpen' } });
    const pill = container.querySelector('.st-filter-pill')!;

    expect(pill.getAttribute('data-size')).toBe('medium');
    expect(pill.getAttribute('data-width')).toBe('auto');
});
