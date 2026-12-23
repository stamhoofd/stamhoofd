import '@stamhoofd/scss/base/text-styles-output.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import STDefinitionList from './STDefinitionList.vue';
import STDefinitionListItem from './STDefinitionListItem.vue';

function renderList(items: { label: string; value?: string | null; attrs?: Record<string, string>; slot?: () => unknown }[]) {
    return render(defineComponent({
        setup: () => () => h(STDefinitionList, () => items.map(item => h(STDefinitionListItem, { label: item.label, value: item.value, ...item.attrs }, item.slot))),
    }));
}

test('renders a description list with a term and a description per item', async () => {
    const screen = renderList([
        { label: 'Naam', value: 'Lotte Peeters' },
        { label: 'Geboortedatum', value: '12 maart 2014' },
    ]);
    const list = screen.container.querySelector('dl')!;

    expect([...list.children].map(child => child.tagName)).toEqual(['DT', 'DD', 'DT', 'DD']);
    await expect.element(screen.getByRole('term').first()).toHaveTextContent('Naam');
    await expect.element(screen.getByRole('definition').first()).toHaveTextContent('Lotte Peeters');
});

test('puts the labels in one column and the values next to them', () => {
    const { container } = renderList([
        { label: 'Naam', value: 'Lotte Peeters' },
        { label: 'Geboortedatum', value: '12 maart 2014' },
    ]);
    const [firstLabel, secondLabel] = [...container.querySelectorAll('dt')].map(element => element.getBoundingClientRect());
    const [firstValue, secondValue] = [...container.querySelectorAll('dd')].map(element => element.getBoundingClientRect());

    expect(firstLabel.left).toBe(secondLabel.left);
    expect(firstValue.left).toBe(secondValue.left);
    expect(firstValue.left).toBeGreaterThan(secondLabel.right);
    expect(firstValue.top).toBe(firstLabel.top);
    expect(secondLabel.top).toBeGreaterThan(firstLabel.bottom);
});

test('keeps the line breaks of a text value, and not of the default slot', () => {
    const { container } = renderList([
        { label: 'Adres', value: 'Kerkstraat 12\n9000 Gent' },
        { label: 'Website', slot: () => h('a', { href: 'https://www.example.com' }, 'www.example.com') },
    ]);
    const [address, website] = container.querySelectorAll('dd');

    expect(address.getBoundingClientRect().height).toBeCloseTo(parseFloat(getComputedStyle(address).lineHeight) * 2, 0);
    expect(getComputedStyle(website).whiteSpace).toBe('normal');
    expect(website.querySelector('a')?.textContent).toBe('www.example.com');
});

test('passes attributes to the value', () => {
    const { container } = renderList([{ label: 'Naam', value: 'Lotte Peeters', attrs: { 'data-testid': 'name' } }]);

    expect(container.querySelector('dd')!.dataset.testid).toBe('name');
    expect(container.querySelector('dt')!.dataset.testid).toBeUndefined();
});

test('limits the column of the labels to 40% of a narrow list', () => {
    const { container } = renderList([
        { label: 'Naam van de contactpersoon in geval van nood', value: 'Lotte Peeters' },
        { label: 'Geboortedatum', value: '12 maart 2014' },
    ]);
    container.style.width = '280px';
    const list = container.querySelector('dl')!.getBoundingClientRect();
    const label = container.querySelector('dt')!.getBoundingClientRect();
    const value = container.querySelector('dd')!.getBoundingClientRect();

    expect(label.width).toBeLessThanOrEqual(280 * 0.4);
    expect(value.right).toBeLessThanOrEqual(list.right);
});

test('takes no space without items', () => {
    const { container } = renderList([]);

    expect(container.querySelector('dl')!.getBoundingClientRect().height).toBe(0);
});

test('size small has the text style of a description and lines up the values of several lists', () => {
    const { container } = render(() => [['IBAN', 'BE68'], ['Naam', 'Lotte']].map(([label, value]) => h(STDefinitionList, { size: 'small' }, () => h(STDefinitionListItem, { label: label!, value }))));
    const [first, second] = [...container.querySelectorAll('dd')].map(element => element.getBoundingClientRect());

    expect(getComputedStyle(container.querySelector('dt')!).fontSize).toBe('13px');
    expect(container.querySelector('.details-grid')).toBeNull();
    expect(first!.left).toBe(second!.left);
});
