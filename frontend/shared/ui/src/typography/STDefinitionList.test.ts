import '../../.storybook/preview.scss';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { h, ref } from 'vue';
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

function isBeside(container: Element, index = 0) {
    const label = container.querySelectorAll('dt')[index]!.getBoundingClientRect();
    const value = container.querySelectorAll('dd')[index]!.getBoundingClientRect();
    return value.left >= label.right && value.top < label.bottom;
}

test.each([
    [600, 'Lotte Peeters', true],
    [300, 'Lotte Peeters', true],
    [300, 'Zaterdag 14 maart 2026, 14:00 - 17:00 in het lokaal', true],
    [300, 'lotte.peeters.penningmeester@demovereniging.be', false],
    [600, 'lotte.peeters.penningmeester@demovereniging.be', true],
])('in a list of %i px with "%s", the labels are next to the values: %s', (width, value, beside) => {
    const { container } = renderList([{ label: 'Naam', value: 'An' }, { label: 'Contact', value }], { width });

    // For all the rows or for none
    expect([isBeside(container, 0), isBeside(container, 1)]).toEqual([beside, beside]);
});

test('a label that does not fit in its column is not broken', () => {
    const { container } = renderList([{ label: 'Rijksregisternummerregistratie', value: 'Ja' }], { width: 300 });

    expect(isBeside(container)).toBe(false);
});

test('shows the icons of a stacked row in a wide list', () => {
    const { container } = renderList([{ label: 'Notities', value: 'Bel aan.', icon: 'edit', layout: 'stacked' }], { width: 600 });

    expect(container.querySelector('dt .icon')!.checkVisibility()).toBe(true);
});

test.each([undefined, 'calculator'])('lines up the values of a narrow list behind the longest label, with icon %s', (icon) => {
    const { container } = renderList([{ label: 'Totaal', value: '€ 118,44', icon }, { label: 'Ingehouden kosten', value: '- € 1,56', icon }], { width: 340 });
    const labels = [...container.querySelectorAll('dt > .st-definition-list-item-label')].map(element => element.getBoundingClientRect());
    const values = [...container.querySelectorAll('dd')].map(element => element.getBoundingClientRect());

    expect(values[0]!.left).toBe(values[1]!.left);
    expect(values[0]!.left - labels[1]!.right).toBeGreaterThanOrEqual(20);
    expect(values[0]!.left - labels[1]!.right).toBeLessThan(24);
    // Not broken over several lines
    expect(labels[1]!.height).toBe(labels[0]!.height);
});

test('moves the labels when the content or the width changes', async () => {
    const value = ref('An');
    const width = ref(300);
    const { container } = render(() => h('div', { style: { width: `${width.value}px` } }, h(STDefinitionList, () => h(STDefinitionListItem, { label: 'Contact', value: value.value }))));
    expect(isBeside(container)).toBe(true);

    value.value = 'lotte.peeters.penningmeester@demovereniging.be';
    await expect.poll(() => isBeside(container)).toBe(false);

    width.value = 600;
    await expect.poll(() => isBeside(container)).toBe(true);
});

test('hides the icons in a narrow list', () => {
    for (const [width, visible] of [[600, true], [300, false]] as const) {
        const { container } = renderList([{ label: 'Naam', value: 'An', icon: 'user' }], { width });
        expect(container.querySelector('dt .icon')!.checkVisibility()).toBe(visible);
    }
});

test('a list below a value gets the full width of a narrow list', () => {
    const { container } = render(() => h('div', { style: { width: '300px' } }, h(STDefinitionList, () => [
        h(STDefinitionListItem, { label: 'Naam', value: 'An' }),
        h(STDefinitionListItem, { label: 'Facturatiegegevens', value: 'Bakkerij' }, { footer: () => h(STDefinitionList, { size: 'small' }, () => h(STDefinitionListItem, { label: 'E-mailadres', value: 'boekhouding@demovereniging.be' })) }),
    ])));

    expect(isBeside(container, 0)).toBe(true);
    expect(isBeside(container, 1)).toBe(false);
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

    screen.container.querySelector('dt')!.scrollIntoView({ block: 'center' });
    const label = screen.container.querySelector('dt')!.getBoundingClientRect();
    const target = document.elementFromPoint(label.left + 2, label.top + 2)!;
    expect(target.tagName).toBe('BUTTON');
    (target as HTMLButtonElement).click();

    expect(onClick).toHaveBeenCalledOnce();
});

test('the label of a selectable row lines up with the first line of a long value', () => {
    const { container } = renderList([{ label: 'Activiteit', value: 'Zomerkamp van de kapoenen en de welpen in de Ardennen met een overnachting in tenten', selectable: true }], { width: 500 });
    const label = container.querySelector('.st-definition-list-item-label')!.getBoundingClientRect();
    const value = container.querySelector('.st-definition-list-item-text')!.getBoundingClientRect();

    expect(value.height).toBeGreaterThan(label.height * 1.8);
    expect(Math.abs(label.top - value.top)).toBeLessThan(6);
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

test('a variant only adds its icon at the end of the row', () => {
    const { container } = renderList([
        { label: 'Betaald', value: '€ 50', variant: 'warning', variantLabel: 'Niet volledig betaald', description: 'Nog € 31 te ontvangen' },
        { label: 'Totaal', value: '€ 81', description: 'Incl. btw' },
    ]);
    const [warning, plain] = [...container.querySelectorAll('dd')];

    expect(warning!.querySelector('.icon.warning')!.getAttribute('aria-label')).toBe('Niet volledig betaald');
    expect(warning!.querySelector('.icon.warning')!.getBoundingClientRect().right).toBeCloseTo(warning!.getBoundingClientRect().right, 0);
    expect(plain!.querySelector('.icon')).toBeNull();
    const color = (row: Element) => getComputedStyle(row.querySelector('.st-definition-list-item-description')!).color;
    expect(color(warning!)).toBe(color(plain!));
});

test('a long word in a truncated description does not place the labels above the values', () => {
    const email = 'lotte.peeters.penningmeester@demovereniging.be';
    const { container } = renderList([{ label: 'Besteller', value: 'Lotte Peeters', description: email, truncateDescription: true }], { width: 300 });
    const description = container.querySelector('.st-definition-list-item-description')!;

    expect(isBeside(container)).toBe(true);
    expect(description.scrollWidth).toBeGreaterThan(description.clientWidth);

    expect(isBeside(renderList([{ label: 'Besteller', value: 'Lotte Peeters', description: email }], { width: 300 }).container)).toBe(false);
});

test('an amount on the right stands before the arrow', () => {
    const { container } = renderList([{ label: 'Betaling 1', value: 'Overschrijving', selectable: true }], { slots: { right: () => '€ 50' } });
    const right = container.querySelector('.st-definition-list-item-right')!.getBoundingClientRect();

    expect(right.left).toBeGreaterThan(container.querySelector('.st-definition-list-item-content')!.getBoundingClientRect().left);
    expect(right.right).toBeLessThanOrEqual(container.querySelector('.st-definition-list-item-arrow')!.getBoundingClientRect().left);
});

test('a list below a value has the color of that value, which is larger in a narrow list', () => {
    const details = () => h(STDefinitionList, { size: 'small' }, () => h(STDefinitionListItem, { label: 'Btw-nummer', value: 'BE0123.456.749' }));
    const style = (width: number) => {
        const { container } = renderList([{ label: 'Klant', value: 'Demobedrijf' }], { width, slots: { footer: details } });
        return {
            value: getComputedStyle(container.querySelector('dd .st-definition-list-item-value')!),
            details: [...container.querySelectorAll('dl dl :is(dt, dd)')].map(element => getComputedStyle(element).color),
        };
    };
    const wide = style(600);
    const narrow = style(300);

    expect(wide.details).toEqual([wide.value.color, wide.value.color]);
    expect([wide.value.fontSize, narrow.value.fontSize]).toEqual(['15px', '17px']);

    // Below the title of a list row it is a description
    const { container } = renderList([{ label: 'Rekening', value: 'BE68 5390 0754 7034' }], { size: 'small' });
    expect(getComputedStyle(container.querySelector('dd')!).color).not.toBe(wide.value.color);
});

test('keeps a small button next to a value of several lines in a selectable row', () => {
    const { container } = renderList([{ label: 'Voor', value: 'Zomerkamp van de kapoenen en de welpen in de Ardennen met een overnachting in tenten', selectable: true }], {
        width: 500,
        slots: { suffix: () => h('button', { type: 'button', style: 'width: 16px; height: 16px; padding: 0; border: 0' }) },
    });
    const value = container.querySelector('.st-definition-list-item-action')!.getBoundingClientRect();
    const button = container.querySelector('.st-definition-list-item-suffix')!.getBoundingClientRect();

    expect(value.height).toBeGreaterThan(40);
    expect(button.top).toBeLessThan(value.top + 20);
    expect(button.left).toBeGreaterThanOrEqual(value.right);
});

test('a button in the suffix or the actions of a selectable row does not open the row', async () => {
    const onClick = vi.fn();
    const onSuffix = vi.fn();
    const onAction = vi.fn();
    const screen = renderList([{ label: 'Factuur', value: '2026-0142', selectable: true, onClick }], {
        slots: {
            suffix: () => h('button', { type: 'button', onClick: onSuffix }, 'Meer info'),
            actions: () => h('button', { type: 'button', onClick: onAction }, 'Wijzig'),
        },
    });

    await userEvent.click(screen.getByRole('button', { name: 'Meer info' }));
    await userEvent.click(screen.getByRole('button', { name: 'Wijzig' }));

    expect(onSuffix).toHaveBeenCalledOnce();
    expect(onAction).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
});

test.each(['medium', 'small'] as const)('hovering a selectable row in a %s list only colors that row', async (size) => {
    const screen = renderList([{ label: 'Lid', value: 'Lotte', selectable: true }, { label: 'Factuur', value: '2026-0142', selectable: true }], { size });
    const background = (name: string) => getComputedStyle(screen.getByRole('button', { name }).element(), '::before');

    await userEvent.hover(screen.getByRole('button', { name: 'Factuur 2026-0142' }));

    await expect.poll(() => background('Factuur 2026-0142').opacity).toBe('1');
    expect(background('Lid Lotte').opacity).toBe('0');
    expect(parseFloat(background('Factuur 2026-0142').height)).toBeLessThan(screen.container.querySelector('dl')!.getBoundingClientRect().height * 0.7);
});

test('size small lines up the values of several lists', () => {
    const { container } = render(() => [['IBAN', 'BE68'], ['Naam', 'Lotte']].map(([label, value]) => h(STDefinitionList, { size: 'small' }, () => h(STDefinitionListItem, { label: label!, value }))));
    const [first, second] = [...container.querySelectorAll('dd')].map(element => element.getBoundingClientRect());

    expect(first!.left).toBe(second!.left);
    expect(first!.top).toBeLessThan(second!.top);
});
