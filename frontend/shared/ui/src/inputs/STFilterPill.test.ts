import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STIcon from '../typography/STIcon.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import STThumbnailStack from '../typography/STThumbnailStack.vue';
import STFilterPill from './STFilterPill.vue';

type PillProps = InstanceType<typeof STFilterPill>['$props'];

const ageGroup: PillProps = { icon: 'group', name: 'Leeftijdsgroep', operator: 'is', value: 'Kapoenen, Welpen' };

function segments(container: HTMLElement) {
    return [...container.querySelectorAll<HTMLElement>('.segment')];
}

test('gives the name, operator, value and remove button their own click zone', async () => {
    const targets: (EventTarget | null)[] = [];
    const onClick = vi.fn((_segment: string, event: MouseEvent) => targets.push(event.currentTarget));
    const onRemove = vi.fn();
    const { container } = render(STFilterPill, { props: { ...ageGroup, onClick, onRemove } });
    const [name, operator, value, remove] = segments(container);

    expect(segments(container).map(segment => segment.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON', 'BUTTON']);
    expect(segments(container).map(segment => segment.textContent!.trim())).toEqual(['Leeftijdsgroep', 'is', 'Kapoenen, Welpen', '']);

    name.click();
    operator.click();
    value.click();
    expect(onClick.mock.calls.map(call => call[0])).toEqual(['name', 'operator', 'value']);
    expect(targets).toEqual([name, operator, value]);
    expect(onRemove).not.toHaveBeenCalled();

    remove.click();
    expect(onRemove).toHaveBeenCalledOnce();
    expect(onClick).toHaveBeenCalledTimes(3);
});

test('shows the parts without their own action as text, without a click zone', async () => {
    const onClick = vi.fn();
    const screen = render(STFilterPill, { props: { ...ageGroup, interactive: ['value'], onClick } });
    screen.container.style.setProperty('--color-background-shade', 'rgb(240, 240, 240)');
    const [name, operator, value, remove] = segments(screen.container);

    expect([name, operator, value, remove].map(segment => segment.tagName)).toEqual(['SPAN', 'SPAN', 'BUTTON', 'BUTTON']);
    expect([name, operator].map(segment => segment.getAttribute('aria-expanded'))).toEqual([null, null]);
    expect([name, operator].map(segment => getComputedStyle(segment).cursor)).toEqual(['auto', 'auto']);

    name.click();
    operator.click();
    value.click();
    expect(onClick.mock.calls.map(call => call[0])).toEqual(['value']);

    await screen.rerender({ ...ageGroup, interactive: ['value'], open: 'value' });
    expect(getComputedStyle(name).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(value).backgroundColor).toBe('rgb(240, 240, 240)');
});

test('labels the remove button and hides the icons from assistive technology', () => {
    const { container } = render(STFilterPill, { props: ageGroup });
    const remove = container.querySelector('.remove-segment')!;

    expect(remove.getAttribute('aria-label')).toContain('Leeftijdsgroep');
    expect([...container.querySelectorAll('.icon')].every(icon => icon.getAttribute('aria-hidden') === 'true')).toBe(true);
});

test('describes the operator and value buttons with the name of the filter', async () => {
    const screen = render(STFilterPill, { props: { ...ageGroup, namePrefix: 'Medische fiche', interactive: ['operator', 'value'] } });

    await expect.element(screen.getByRole('button', { name: 'is', exact: true })).toHaveAccessibleDescription('Medische fiche › Leeftijdsgroep');
    await expect.element(screen.getByRole('button', { name: 'Kapoenen, Welpen', exact: true })).toHaveAccessibleDescription('Medische fiche › Leeftijdsgroep');
});

test('describes the operator and conditions of a relation with its name, but not the name itself', async () => {
    const screen = render(STFilterPill, { props: {
        name: 'historische inschrijving',
        operator: 'Heeft',
        conditions: [{ name: 'werkjaar', operator: 'is', value: '2025-2026' }],
    } });

    await expect.element(screen.getByRole('button', { name: 'Heeft', exact: true })).toHaveAccessibleDescription('historische inschrijving');
    await expect.element(screen.getByRole('button', { name: 'werkjaar is 2025-2026', exact: true })).toHaveAccessibleDescription('historische inschrijving');
    await expect.element(screen.getByRole('button', { name: 'historische inschrijving', exact: true })).not.toHaveAttribute('aria-describedby');
});

test('gives the buttons of a filter group without a name no description', () => {
    const { container } = render(STFilterPill, { props: { operator: 'of', conditions: [{ name: 'Leeftijdsgroep', operator: 'is', value: 'Givers' }] } });

    expect(container.querySelector('[aria-describedby]')).toBeNull();
});

test('marks the open part as expanded and keeps it light gray', async () => {
    const screen = render(STFilterPill, { props: ageGroup });
    screen.container.style.setProperty('--color-background-shade', 'rgb(240, 240, 240)');
    const [name, operator, value] = segments(screen.container);

    expect([name, operator, value].map(segment => segment.getAttribute('aria-expanded'))).toEqual(['false', 'false', 'false']);

    await screen.rerender({ ...ageGroup, open: 'operator' });

    expect([name, operator, value].map(segment => segment.getAttribute('aria-expanded'))).toEqual(['false', 'true', 'false']);
    expect(getComputedStyle(operator).backgroundColor).toBe('rgb(240, 240, 240)');
    expect(getComputedStyle(value).backgroundColor).toBe('rgba(0, 0, 0, 0)');
});

test('shows a read-only pill as text, without click zones or remove button', () => {
    const onClick = vi.fn();
    const { container } = render(STFilterPill, { props: { ...ageGroup, readonly: true, size: 'small', onClick } });

    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('.remove-segment')).toBeNull();
    expect(container.querySelector('[aria-expanded]')).toBeNull();

    segments(container)[0].click();
    expect(onClick).not.toHaveBeenCalled();
});

test('gives only the interactive parts of a read-only pill a click zone, without a remove button', () => {
    const onClick = vi.fn();
    const { container } = render(STFilterPill, { props: { ...ageGroup, readonly: true, interactive: ['value'], onClick } });

    expect(segments(container).map(segment => segment.tagName)).toEqual(['SPAN', 'SPAN', 'BUTTON']);
    segments(container)[2].click();
    expect(onClick.mock.calls.map(call => call[0])).toEqual(['value']);
});

test('shows the operator of a relation first, then its name and its conditions as one click zone', () => {
    const onClick = vi.fn();
    const { container } = render(STFilterPill, { props: {
        icon: 'links',
        name: 'historische inschrijving',
        operator: 'Heeft',
        connector: 'en',
        conditions: [{ name: 'werkjaar', operator: 'is', value: '2025-2026' }, { name: 'prijs', operator: '>', value: '€ 10,00' }],
        onClick,
    } });
    const [operator, name, conditions] = segments(container);

    expect(segments(container).map(segment => segment.className.replace('segment ', ''))).toEqual(['operator-segment', 'name-segment', 'value-segment', 'remove-segment']);
    expect(operator.textContent!.trim()).toBe('Heeft');
    expect(name.textContent!.trim()).toBe('historische inschrijving');
    expect(name.querySelector('.st-icon.links')).not.toBeNull();
    expect(conditions.textContent).toBe('werkjaar is 2025-2026 en prijs > € 10,00');
    expect(conditions.querySelector('.text')!.getAttribute('title')).toBe('werkjaar is 2025-2026 en prijs > € 10,00');
    expect([...conditions.querySelectorAll('.muted')].map(token => token.textContent!.trim())).toEqual(['is', 'en', '>']);

    expect(container.querySelector('.remove-segment')!.getAttribute('aria-label')).toBe('Heeft historische inschrijving verwijderen');

    operator.click();
    name.click();
    conditions.click();
    expect(onClick.mock.calls.map(call => call[0])).toEqual(['operator', 'name', 'value']);
});

test('shows a filter group without a name', () => {
    const { container } = render(STFilterPill, { props: {
        connector: 'of',
        conditions: [{ name: 'Leeftijdsgroep', operator: 'is', value: 'Givers' }, { name: '(…)' }],
    } });

    expect(container.querySelector('.name-segment')).toBeNull();
    expect(segments(container).map(segment => segment.textContent)).toEqual(['Leeftijdsgroep is Givers of (…)', '']);
});

test('shows the name prefix in gray and keeps the full name in the tooltip', () => {
    const { container } = render(STFilterPill, { props: { icon: 'check-box', namePrefix: 'Medische fiche', name: 'Allergieën', operator: 'is', value: 'Aangevinkt' } });
    const name = container.querySelector('.name-segment .text')!;

    expect(name.textContent).toBe('Medische fiche › Allergieën');
    expect(name.querySelector('.muted')!.textContent).toBe('Medische fiche › ');
    expect(name.getAttribute('title')).toBe('Medische fiche › Allergieën');
});

test.each([['small', 24], ['medium', 28], ['large', 40]] as const)('size %s is %i px high', (size, height) => {
    const { container } = render(STFilterPill, { props: { ...ageGroup, size } });

    expect(container.querySelector('.st-filter-pill')!.getBoundingClientRect().height).toBe(height);
    expect(container.querySelector('.remove-segment')!.getBoundingClientRect().width).toBe(height);
});

test('gives value icons the size of the pill, 2 px apart', () => {
    const { container } = render(STFilterPill, {
        props: ageGroup,
        slots: { 'value-prefix': () => [h(STIcon, { name: 'new' }), h(STIcon, { name: 'clock' })] },
    });
    const [first, second] = [...container.querySelectorAll('.value-prefix .icon')].map(icon => icon.getBoundingClientRect());

    expect(first.width).toBe(14);
    expect(second.left).toBe(first.right + 2);
});

test('truncates the name and value to fit a narrow parent', () => {
    const { container } = render(() => h('div', { style: 'width: 240px' }, [
        h(STFilterPill, { icon: 'warning', name: 'Ontbrekende gegevens van het lid', operator: 'is', value: 'Adres, Noodcontact, Huisarts' }),
    ]));
    const pill = container.querySelector('.st-filter-pill')!;
    const name = pill.querySelector<HTMLElement>('.name-segment .text')!;
    const value = pill.querySelector<HTMLElement>('.value-segment .text')!;

    expect(pill.getBoundingClientRect().width).toBe(240);
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    expect(value.scrollWidth).toBeGreaterThan(value.clientWidth);
    expect(getComputedStyle(name).textOverflow).toBe('ellipsis');
    expect(pill.querySelector('.operator-segment')!.textContent).toBe('is');
});

test('fills the width of the parent and lets the value take the space at full width', () => {
    const { container } = render(() => h('div', { style: 'width: 360px' }, [
        h(STFilterPill, { icon: 'history', name: 'Leeftijd', operator: '≥', value: '7', size: 'large', width: 'full' }),
    ]));
    const pill = container.querySelector('.st-filter-pill')!.getBoundingClientRect();
    const value = container.querySelector('.value-segment')!.getBoundingClientRect();
    const remove = container.querySelector('.remove-segment')!.getBoundingClientRect();

    expect(pill.width).toBe(360);
    expect(remove.right).toBe(pill.right - 1);
    expect(value.right).toBe(remove.left);
});

test('keeps a short value complete and truncates a long name at full width', () => {
    const { container } = render(() => h('div', { style: 'width: 320px' }, [
        h(STFilterPill, { icon: 'warning', name: 'Ontbrekende gegevens van het lid', operator: 'is', value: 'Adres', size: 'large', width: 'full' }),
    ]));
    const name = container.querySelector<HTMLElement>('.name-segment .text')!;
    const value = container.querySelector<HTMLElement>('.value-segment .text')!;

    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    expect(value.scrollWidth).toBe(value.clientWidth);
});

test('gives a short name its natural width at full width and a long value the rest', () => {
    const props: PillProps = { icon: 'group', name: 'Groep', operator: 'is', value: 'Kapoenen, Welpen, Jonggivers, Givers', size: 'large' };
    const { container } = render(() => [
        h('div', { style: 'width: 480px' }, [h(STFilterPill, props)]),
        h('div', { style: 'width: 300px' }, [h(STFilterPill, { ...props, width: 'full' })]),
    ]);
    const [auto, full] = [...container.querySelectorAll<HTMLElement>('.st-filter-pill')];
    const nameWidth = (pill: HTMLElement) => pill.querySelector('.name-segment')!.getBoundingClientRect().width;
    const name = full.querySelector<HTMLElement>('.name-segment .text')!;
    const value = full.querySelector('.value-segment')!.getBoundingClientRect();
    const operator = full.querySelector('.operator-segment')!.getBoundingClientRect();
    const remove = full.querySelector('.remove-segment')!.getBoundingClientRect();

    expect(name.scrollWidth).toBe(name.clientWidth);
    expect(nameWidth(full)).toBeCloseTo(nameWidth(auto), 1);
    expect(value.left).toBe(operator.right);
    expect(value.right).toBe(remove.left);
});

test('gives a short value only its own width at full width, so a long name gets the rest', () => {
    const { container } = render(() => h('div', { style: 'width: 340px' }, [
        h(STFilterPill, { icon: 'text-style', name: 'Naam (voor- en achternaam)', operator: 'bevat', value: 'Claes', size: 'large', width: 'full' }),
    ]));
    const name = container.querySelector<HTMLElement>('.name-segment')!;
    const nameText = name.querySelector<HTMLElement>('.text')!;
    const value = container.querySelector<HTMLElement>('.value-segment')!;
    const valueText = value.querySelector<HTMLElement>('.text')!;
    const remove = container.querySelector('.remove-segment')!.getBoundingClientRect();

    expect(valueText.scrollWidth).toBeLessThanOrEqual(valueText.clientWidth);
    // The value segment is its padding (2 × 12 px), border and text, without empty space after the text
    expect(value.getBoundingClientRect().width).toBeLessThanOrEqual(valueText.getBoundingClientRect().width + 2 * 12 + 3);
    expect(value.getBoundingClientRect().right).toBe(remove.left);
    // The name is still too long, but gets the width the value does not use
    expect(nameText.scrollWidth).toBeGreaterThan(nameText.clientWidth);
    expect(container.querySelector<HTMLElement>('.name-segment > .text')!.getBoundingClientRect().width).toBeGreaterThan(130);
});

test('keeps part of a long value visible when the name alone is too long at full width', () => {
    const { container } = render(() => h('div', { style: 'width: 320px' }, [
        h(STFilterPill, { icon: 'warning', name: 'Ontbrekende gegevens van het lid en de ouders', operator: 'is', value: 'Adres, Noodcontact, Huisarts', size: 'large', width: 'full' }),
    ]));
    const name = container.querySelector<HTMLElement>('.name-segment .text')!;
    const value = container.querySelector<HTMLElement>('.value-segment .text')!;

    expect(container.querySelector('.st-filter-pill')!.getBoundingClientRect().width).toBe(320);
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    expect(value.clientWidth).toBeGreaterThan(50);
    expect(container.querySelector('.remove-segment')!.getBoundingClientRect().width).toBe(40);
});

/** Checks that the element is shown and lies within the pill. */
function expectInsidePill(element: HTMLElement, pill: HTMLElement) {
    const box = element.getBoundingClientRect();
    const pillBox = pill.getBoundingClientRect();
    expect(box.width).toBeGreaterThan(0);
    expect(box.left).toBeGreaterThanOrEqual(pillBox.left);
    expect(box.right).toBeLessThanOrEqual(pillBox.right);
}

const isTruncated = (text: HTMLElement) => text.scrollWidth > Math.ceil(text.getBoundingClientRect().width);

// A pill in the filter sheet on a 390 px wide phone is about 358 px wide
test.each([640, 358, 300])('keeps the images of the values and the icon at full width and %i px, and truncates the text within the pill', (width) => {
    const { container } = render(() => h('div', { style: `width: ${width}px` }, [
        h(STFilterPill, { ...ageGroup, value: 'Kapoenen, Welpen, Jonggivers', size: 'large', width: 'full' }, {
            'value-prefix': () => h(STThumbnailStack, { size: 'small' }, () => [h(STThumbnail, { initials: 'K', size: 'small' }), h(STThumbnail, { initials: 'W', size: 'small' })]),
        }),
    ]));
    const pill = container.querySelector<HTMLElement>('.st-filter-pill')!;
    const prefix = container.querySelector<HTMLElement>('.value-prefix')!;
    const value = container.querySelector<HTMLElement>('.value-segment > .text')!;

    expect(pill.getBoundingClientRect().width).toBe(width);
    for (const element of [
        container.querySelector<HTMLElement>('.name-segment .pill-icon')!,
        container.querySelector<HTMLElement>('.name-segment > .text')!,
        prefix,
        value,
        container.querySelector<HTMLElement>('.remove-segment')!,
    ]) {
        expectInsidePill(element, pill);
    }
    // The two thumbnails keep their full width
    expect(prefix.getBoundingClientRect().width).toBe(prefix.scrollWidth);
    expect(isTruncated(value)).toBe(width < 640);
    expect(getComputedStyle(value).textOverflow).toBe('ellipsis');
});

const relation: PillProps = { icon: 'links', operator: 'Heeft', name: 'historische inschrijving', connector: 'en', conditions: [{ name: 'werkjaar', operator: 'is', value: '2025-2026' }] };
const group: PillProps = { connector: 'of', conditions: [{ name: 'Leeftijdsgroep', operator: 'is', value: 'Givers' }, { name: '(…)' }] };

test.each([
    ['with a value', { icon: 'history', name: 'Leeftijd', operator: '≥', value: '7' }, '.value-segment'],
    ['without a value', { icon: 'ticket', name: 'Kortingscode', operator: 'is leeg' }, '.name-segment'],
    ['with only a name', { icon: 'warning', name: 'Onbekende filter' }, '.name-segment'],
    ['with only an operator', { operator: 'is leeg' }, '.operator-segment'],
    ['of a relation', relation, '.value-segment'],
    ['of a group', group, '.value-segment'],
] as const)('gives the extra width of a full-width pill %s to one part, not to the remove button', (_, props, growing) => {
    const { container } = render(() => h('div', { style: 'width: 480px' }, [
        h(STFilterPill, { ...props, size: 'large' }),
        h(STFilterPill, { ...props, size: 'large', width: 'full' }),
    ]));
    const [auto, full] = [...container.querySelectorAll<HTMLElement>('.st-filter-pill')];
    const widths = (pill: HTMLElement) => segments(pill).map(segment => segment.getBoundingClientRect().width);
    const extra = full.getBoundingClientRect().width - auto.getBoundingClientRect().width;
    const index = segments(full).indexOf(full.querySelector<HTMLElement>(growing)!);
    const expected = widths(auto);
    expected[index] += extra;

    expect(full.getBoundingClientRect().width).toBe(480);
    expect(extra).toBeGreaterThan(0);
    widths(full).forEach((width, i) => expect(width).toBeCloseTo(expected[i], 1));
    expect(full.querySelector('.remove-segment')!.getBoundingClientRect().width).toBe(40);
});

function renderRelation(width: number) {
    const { container } = render(() => h('div', { style: `width: ${width}px` }, [
        h(STFilterPill, {
            ...relation,
            name: 'huidige inschrijving',
            conditions: [{ name: 'Inschrijvingsgroep', operator: 'is', value: 'Juniors, Vlinders' }],
            size: 'large',
            width: 'full',
        }),
    ]));
    const conditions = container.querySelector<HTMLElement>('.value-segment > .text')!;
    const [conditionName, operator, value] = [...conditions.querySelectorAll<HTMLElement>('.token')];
    return { container, conditions, conditionName, operator, value };
}

// A pill in the filter sheet on a 390 px wide phone is about 358 px wide
test('gives up the width of the name of a relation first on a phone, so more of its values show', () => {
    const { container, conditions, conditionName, operator, value } = renderRelation(358);
    const pill = container.querySelector<HTMLElement>('.st-filter-pill')!;
    const name = container.querySelector<HTMLElement>('.name-segment > .text')!;

    for (const element of [container.querySelector<HTMLElement>('.name-segment .pill-icon')!, name, conditions, operator, value, container.querySelector<HTMLElement>('.remove-segment')!]) {
        expectInsidePill(element, pill);
    }
    // The name of the relation is shortened to 3em, and the conditions get the rest: far more than the name, where they
    // used to share the width equally. Whether “Vlinders” fits depends on the font.
    expect(isTruncated(name)).toBe(true);
    expect(name.getBoundingClientRect().width).toBeCloseTo(3 * 15, 0);
    expect(container.querySelector('.value-segment')!.getBoundingClientRect().width).toBeGreaterThan(1.5 * container.querySelector('.name-segment')!.getBoundingClientRect().width);
    expect(isTruncated(conditionName)).toBe(true);
    expect(container.querySelector('.remove-segment')!.getBoundingClientRect().width).toBe(40);
});

test('drops the name of a condition before shortening its value when the name of a relation is already as short as it gets', () => {
    const { container, conditions, conditionName, operator, value } = renderRelation(300);
    const pill = container.querySelector<HTMLElement>('.st-filter-pill')!;
    const name = container.querySelector<HTMLElement>('.name-segment > .text')!;

    for (const element of [container.querySelector<HTMLElement>('.name-segment .pill-icon')!, name, conditions, operator, value]) {
        expectInsidePill(element, pill);
    }
    // The name is as short as it gets: 30% of the pill within its 1 px borders
    expect(isTruncated(name)).toBe(true);
    expect(container.querySelector('.name-segment')!.getBoundingClientRect().width).toBeCloseTo(0.3 * (300 - 2), 1);
    // The values get all the width of the conditions except for the gray “is”
    expect(conditionName.getBoundingClientRect().width).toBe(0);
    expect(value.getBoundingClientRect().width).toBeCloseTo(conditions.getBoundingClientRect().width - operator.getBoundingClientRect().width, 1);
    expect(isTruncated(value)).toBe(true);
    expect(getComputedStyle(value).textOverflow).toBe('ellipsis');
});

test.each([260, 200])('keeps the conditions and the × of a relation in a narrow pill of %i px', (width) => {
    const { container, value } = renderRelation(width);
    const pill = container.querySelector<HTMLElement>('.st-filter-pill')!;
    const nameSegment = container.querySelector<HTMLElement>('.name-segment')!;
    const valueSegment = container.querySelector<HTMLElement>('.value-segment')!;

    for (const element of [container.querySelector<HTMLElement>('.name-segment .pill-icon')!, value, container.querySelector<HTMLElement>('.remove-segment')!]) {
        expectInsidePill(element, pill);
    }
    // The name keeps at most 30% of the pill, the conditions get the rest
    expect(nameSegment.getBoundingClientRect().width).toBeLessThanOrEqual(0.3 * width + 0.5);
    expect(value.getBoundingClientRect().width).toBeGreaterThan(0);
    if (width >= 260) {
        expect(valueSegment.getBoundingClientRect().width).toBeGreaterThanOrEqual(nameSegment.getBoundingClientRect().width);
    }
});

test('cuts off several conditions at the end as one text, so no condition disappears completely', () => {
    const { container } = render(() => h('div', { style: 'width: 358px' }, [
        h(STFilterPill, {
            ...relation,
            name: 'huidige inschrijving',
            conditions: [{ name: 'Inschrijvingsgroep', operator: 'is', value: 'Juniors, Vlinders' }, { name: 'Werkjaar', operator: 'is', value: '2025-2026' }],
            size: 'large',
            width: 'full',
        }),
    ]));
    const conditions = container.querySelector<HTMLElement>('.value-segment > .text')!;

    expect(getComputedStyle(conditions).display).not.toBe('flex');
    expect(isTruncated(conditions)).toBe(true);
    expect(getComputedStyle(conditions).textOverflow).toBe('ellipsis');
    expect(conditions.querySelector<HTMLElement>('.token')!.getBoundingClientRect().width).toBeGreaterThan(0);
});

test('shows the whitespace in a condition as single spaces', () => {
    const { container } = render(STFilterPill, { props: { ...relation, conditions: [{ name: 'Opmerking', operator: 'is', value: 'Twee\nlijnen' }] } });

    expect(container.querySelector('.value-segment > .text')!.textContent).toBe('Opmerking is Twee lijnen');
});

test('shortens the name of a condition and keeps its value complete when the value fits', () => {
    const { conditionName, value } = renderRelation(440);

    expect(isTruncated(conditionName)).toBe(true);
    expect(conditionName.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(isTruncated(value)).toBe(false);
});

test('shares the width between a long name and a long value at full width', () => {
    const { container } = render(() => h('div', { style: 'width: 300px' }, [
        h(STFilterPill, { icon: 'warning', name: 'Ontbrekende gegevens van het lid', operator: 'is', value: 'Adres, Noodcontact, Huisarts', size: 'large', width: 'full' }),
    ]));
    const name = container.querySelector<HTMLElement>('.name-segment')!;
    const value = container.querySelector<HTMLElement>('.value-segment')!;

    expect(isTruncated(name.querySelector<HTMLElement>('.text')!)).toBe(true);
    expect(isTruncated(value.querySelector<HTMLElement>('.text')!)).toBe(true);
    // The value segment has a 1 px border on its left
    expect(Math.abs(name.getBoundingClientRect().width - value.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
});

test('truncates a long name without a value at full width', () => {
    const { container } = render(() => h('div', { style: 'width: 240px' }, [
        h(STFilterPill, { icon: 'warning', name: 'Ontbrekende gegevens van het lid', operator: 'is leeg', size: 'large', width: 'full' }),
    ]));
    const name = container.querySelector<HTMLElement>('.name-segment .text')!;

    expect(container.querySelector('.st-filter-pill')!.getBoundingClientRect().width).toBe(240);
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    expect(container.querySelector('.operator-segment')!.textContent).toBe('is leeg');
    expect(container.querySelector('.remove-segment')!.getBoundingClientRect().width).toBe(40);
});

test('names the remove button of a pill without a name after its label', () => {
    const { container } = render(STFilterPill, { props: { value: 'Kapoenen', label: 'Leeftijdsgroepen' } });

    expect(container.querySelector('.remove-segment')!.getAttribute('aria-label')).toBe('Leeftijdsgroepen verwijderen');
    expect(container.textContent).not.toContain('Leeftijdsgroepen');
});
