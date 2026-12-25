import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STTableRowTitle from './STTableRowTitle.vue';
import STFactLine from '../typography/STFactLine.vue';
import STTag from '../typography/STTag.vue';
import STThumbnail from '../typography/STThumbnail.vue';

type Slots = Record<string, () => unknown>;

function renderTitle(width: number, props: { title: string; suffix?: string; value?: string; note?: string }, slots: Slots = {}) {
    const { container } = render(STTableRowTitle, { props, slots });
    container.style.width = width + 'px';
    const find = (selector: string) => container.querySelector(selector)!;
    return { container, find, rect: (selector: string) => find(selector).getBoundingClientRect() };
}

function lineCount(element: Element) {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size;
}

const description = () => h(STFactLine, { facts: [{ value: 'Kapoenen' }] });
const oneTag = () => h(STTag, { icon: 'warning', label: 'Nog € 5' });
const longTag = () => h(STTag, { icon: 'location', label: 'Afhalen aan de hoofdingang van het ontmoetingscentrum in de Burgemeester Vandenbroeckstraat' });
const threeTags = () => ['Niet betaald', 'za 13 mrt, 18:00 - 18:30', 'Kerkstraat 12, Gent'].map(label => h(STTag, { icon: 'warning', label }));

test('omits everything that is empty', () => {
    const { container } = renderTitle(400, { title: 'Activiteit' });
    expect(container.textContent).toBe('Activiteit');
    expect(container.querySelector('.value, .suffix, .description, .right, .note')).toBeNull();
});

test('shows a long title in full, beside the value', () => {
    const { container, find, rect } = renderTitle(240, { title: 'Alexandra Van den Nieuwenhuysen', suffix: '#123456', value: '€ 1.123,45' });
    expect(lineCount(find('.title strong'))).toBeGreaterThan(1);
    expect(lineCount(find('.suffix'))).toBe(1);
    expect(lineCount(find('.value'))).toBe(1);
    expect(rect('.title').right).toBeLessThan(rect('.value').left);
    expect(rect('.value').right).toBeCloseTo(container.getBoundingClientRect().right);
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
});

test('never puts something small after the title alone on a line', () => {
    const { container, find, rect } = renderTitle(100, { title: 'Natuurclub Nieuwe Pakketten' }, { suffix: () => h(STThumbnail, { icon: 'group', size: 'medium', filled: true }) });
    expect(container.textContent).toBe('Natuurclub Nieuwe Pakketten');
    for (let width = 100; width <= 300; width++) {
        container.style.width = width + 'px';
        const lines = [...find('.title-end').getClientRects()];
        expect(lines, width + ' px').toHaveLength(1);
        expect(rect('.st-thumbnail').top, width + ' px').toBeGreaterThanOrEqual(lines[0].top - 4);
        expect(container.scrollWidth, width + ' px').toBeLessThanOrEqual(container.clientWidth);
    }
});

test('uses the full width for the description', () => {
    const { container, rect } = renderTitle(300, { title: 'Lotte', value: '€ 1.123,45' }, { description });
    expect(rect('.st-fact-line').left).toBe(rect('.title').left);
    expect(rect('.st-fact-line').right).toBeCloseTo(container.getBoundingClientRect().right);
    expect(rect('.st-fact-line').top).toBeGreaterThanOrEqual(rect('.value').bottom);
});

test('puts a note below the value, or in its place', () => {
    const below = renderTitle(300, { title: 'Lotte', value: '€ 40', note: '€ 20 betaald' }, { description });
    expect(below.rect('.note').top).toBeGreaterThanOrEqual(below.rect('.value').bottom);
    expect(below.rect('.note').right).toBeCloseTo(below.rect('.value').right);

    const instead = renderTitle(300, { title: 'Lotte', note: '12 sep 2026' }, { description });
    expect(instead.rect('.note').top).toBe(instead.rect('.title').top);
    expect(instead.rect('.note').right).toBeCloseTo(instead.container.getBoundingClientRect().right);
});

test('keeps a long note in the place of the value clear of the description', () => {
    const { container, rect } = renderTitle(350, { title: 'Lotte', note: 'Laatst aangepast op 12 september 2026 door Jan' }, { description });
    expect(rect('.note').bottom).toBeLessThanOrEqual(rect('.st-fact-line').top);
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
});

test.each<{ place: 'right' | 'below'; width: number; value?: string; note?: string; tags: () => unknown; reason: string }>([
    { place: 'right', width: 900, tags: threeTags, reason: 'they all fit next to the title' },
    { place: 'right', width: 900, value: '€ 46', tags: threeTags, reason: 'a wide row also has room for the value' },
    { place: 'right', width: 600, value: '€ 46', tags: longTag, reason: 'a long tag is cut' },
    { place: 'right', width: 350, tags: oneTag, reason: 'there is no value on a phone' },
    { place: 'below', width: 350, tags: threeTags, reason: 'they do not all fit' },
    { place: 'below', width: 350, value: '€ 46', tags: oneTag, reason: 'there is a value on a phone' },
    { place: 'below', width: 350, note: '12 sep', tags: oneTag, reason: 'there is a note on a phone' },
])('puts the tags $place at $width px because $reason', ({ place, width, value, note, tags }) => {
    const { container, rect } = renderTitle(width, { title: 'Lotte', value, note }, { description, right: tags });
    if (place === 'right') {
        expect(rect('.right').bottom).toBeLessThanOrEqual(rect('.st-fact-line').bottom);
        expect(rect('.right').left).toBeGreaterThan(rect('.title strong').right);
        expect(rect('.right .st-tag:last-child').right).toBeCloseTo(value ? rect('.value').left - 12 : container.getBoundingClientRect().right);
    } else {
        expect(rect('.right').top).toBeGreaterThanOrEqual(rect('.st-fact-line').bottom);
        expect(rect('.right').left).toBe(rect('.title').left);
    }
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
});
