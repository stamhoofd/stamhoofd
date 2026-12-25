import '@stamhoofd/scss/base/text-styles-output.scss';
import '@stamhoofd/scss/components/icons.scss';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { h } from 'vue';
import STDefinitionList from './STDefinitionList.vue';
import STDefinitionListItem from './STDefinitionListItem.vue';

type Item = InstanceType<typeof STDefinitionListItem>['$props'] & Record<string, unknown>;

function renderList(items: Item[], { width = 600, slots = {}, ...props }: InstanceType<typeof STDefinitionList>['$props'] & { width?: number; slots?: Record<string, () => unknown> } = {}) {
    return render(() => h('div', { style: { width: `${width}px` } }, h(STDefinitionList, props, () => items.map(item => h(STDefinitionListItem, item, slots)))));
}

afterEach(() => {
    vi.restoreAllMocks();
});

test('renders a description list with a term and a description per row', async () => {
    const screen = renderList([
        { label: 'Naam', value: 'Lotte Peeters' },
        { label: 'Geboortedatum', value: '12 maart 2014' },
    ]);
    const list = screen.container.querySelector('dl')!;

    expect([...list.children].map(row => [...row.children].map(child => child.tagName))).toEqual([['DT', 'DD'], ['DT', 'DD']]);
    await expect.element(screen.getByRole('term').first()).toHaveTextContent('Naam');
    await expect.element(screen.getByRole('definition').first()).toHaveTextContent('Lotte Peeters');
});

test('places the label next to the value in a wide list and above it in a narrow list', async () => {
    const items = [{ label: 'Naam', value: 'Lotte Peeters' }];
    const boxes: Record<'label' | 'value', DOMRect>[] = [];
    for (const width of [400, 399]) {
        const { container, unmount } = renderList(items, { width });
        boxes.push({ label: container.querySelector('dt')!.getBoundingClientRect(), value: container.querySelector('dd')!.getBoundingClientRect() });
        await unmount();
    }

    expect(boxes[0]!.value.left).toBeGreaterThanOrEqual(boxes[0]!.label.right);
    expect(boxes[1]!.value.left).toBe(boxes[1]!.label.left);
    expect(boxes[1]!.value.top).toBeGreaterThanOrEqual(boxes[1]!.label.bottom);
});

test('inline keeps the label next to the value in a narrow list, and lines up the values', () => {
    const { container } = renderList([{ label: 'Totaal', value: '€ 118,44' }, { label: 'Ingehouden kosten', value: '- € 1,56' }], { width: 280, layout: 'inline' });
    const labels = [...container.querySelectorAll('dt')].map(element => element.getBoundingClientRect());
    const values = [...container.querySelectorAll('dd')].map(element => element.getBoundingClientRect());

    expect(values[0]!.left).toBeGreaterThanOrEqual(labels[1]!.right);
    expect(values[0]!.left).toBe(values[1]!.left);
});

test('lines up the values, also with those of another list', () => {
    const { container } = render(() => h('div', { style: { width: '600px' } }, [['Naam', 'Lotte'], ['Naam van de contactpersoon in geval van nood', 'An']].map(([label, value]) => h(STDefinitionList, () => h(STDefinitionListItem, { label: label!, value })))));
    const [first, second] = [...container.querySelectorAll('dd')].map(element => element.getBoundingClientRect());

    expect(first!.left).toBe(second!.left);
});

test('stacked places the label above the value in a wide list, for the list or for one row', () => {
    for (const { container } of [
        renderList([{ label: 'Notities', value: 'Bel aan.' }], { layout: 'stacked' }),
        renderList([{ label: 'Notities', value: 'Bel aan.', layout: 'stacked' }]),
    ]) {
        const label = container.querySelector('dt')!.getBoundingClientRect();
        expect(container.querySelector('dd')!.getBoundingClientRect().top).toBeGreaterThanOrEqual(label.bottom);
    }
});

test('hides a row without a value, unless it has a placeholder', () => {
    const { container } = renderList([
        { label: 'Leeg', value: '' },
        { label: 'Geen', value: null },
        { label: 'Lege lijst', value: [] },
        { label: 'Dieet', value: null, placeholder: 'Niet ingevuld', copyable: true },
    ]);

    expect([...container.querySelectorAll('dt')].map(label => label.textContent)).toEqual(['Dieet']);
    expect(container.querySelector('dd')!.textContent).toBe('Niet ingevuld');
    // A placeholder is not something to copy
    expect(container.querySelector('button')).toBeNull();
});

test('takes no space without rows', () => {
    const { container } = renderList([]);

    expect(container.querySelector('dl')!.getBoundingClientRect().height).toBe(0);
});

test('keeps the line breaks of a text value', () => {
    const { container } = renderList([{ label: 'Naam', value: 'Lotte' }, { label: 'Adres', value: 'Kerkstraat 12\n9000 Gent' }]);
    const [name, address] = [...container.querySelectorAll('.st-definition-list-item-text')].map(element => element.getBoundingClientRect().height);

    expect(address! - name!).toBeCloseTo(parseFloat(getComputedStyle(container.querySelector('dd')!).lineHeight), 0);
});

test('shows several values with their descriptions and copies each one', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = renderList([{ label: 'E-mailadres', value: ['lotte@demovereniging.be', { value: 'an@demovereniging.be', description: 'Mama' }], copyable: true }]);

    await expect.element(screen.getByText('Mama')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'an@demovereniging.be' }));

    expect(writeText).toHaveBeenCalledExactlyOnceWith('an@demovereniging.be');
});

test('a selectable row is a button named by its label and value that can be clicked anywhere in the row', async () => {
    const onClick = vi.fn();
    const screen = renderList([{ label: 'Factuur', value: '2026-0142', selectable: true, onClick }]);
    await expect.element(screen.getByRole('button', { name: 'Factuur 2026-0142' })).toBeInTheDocument();

    const label = screen.container.querySelector('dt')!.getBoundingClientRect();
    const target = document.elementFromPoint(label.left + 2, label.top + 2)!;
    expect(target.tagName).toBe('BUTTON');
    (target as HTMLButtonElement).click();

    expect(onClick).toHaveBeenCalledOnce();
});

test('a row that is not selectable has no button', () => {
    const { container } = renderList([{ label: 'Factuur', value: '2026-0142', selectable: false }]);

    expect(container.querySelector('button, a')).toBeNull();
});

test('a row can be a link, or a button that opens a menu', async () => {
    const screen = renderList([
        { label: 'Website', value: 'demovereniging.be', href: 'https://www.stamhoofd.be/', arrow: 'external' },
        { label: 'Status', value: 'Nieuw', selectable: true, arrow: 'down' },
    ]);
    const link = screen.getByRole('link', { name: 'Website demovereniging.be' }).element();

    expect(link.getAttribute('href')).toBe('https://www.stamhoofd.be/');
    expect(link.getAttribute('target')).toBe('_blank');
    await expect.element(screen.getByRole('button', { name: 'Status Nieuw' })).toHaveAttribute('aria-haspopup', 'menu');
});

test('size small lines up the values of several lists', () => {
    const { container } = render(() => [['IBAN', 'BE68'], ['Naam', 'Lotte']].map(([label, value]) => h(STDefinitionList, { size: 'small' }, () => h(STDefinitionListItem, { label: label!, value }))));
    const [first, second] = [...container.querySelectorAll('dd')].map(element => element.getBoundingClientRect());

    expect(first!.left).toBe(second!.left);
    expect(first!.top).toBeLessThan(second!.top);
});
