import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STTableRowTitle from './STTableRowTitle.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STTag from '../typography/STTag.vue';
import STThumbnail from '../typography/STThumbnail.vue';

test('keeps the thumbnail and value visible when the title is truncated', () => {
    const { container } = render(STTableRowTitle, {
        props: { title: 'Een lange naam voor een vereniging op een smal scherm', value: '€ 12' },
        slots: { left: () => h(STThumbnail, { initials: 'ABC', size: 'large' }) },
    });
    container.style.width = '200px';
    const thumbnail = container.querySelector('.st-thumbnail')!.getBoundingClientRect();
    const title = container.querySelector('.title strong')!;
    expect(thumbnail.width).toBeGreaterThan(0);
    expect(thumbnail.right).toBeLessThan(title.getBoundingClientRect().left);
    expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
    expect(container.querySelector('.value')!.getBoundingClientRect().right).toBeCloseTo(container.getBoundingClientRect().right);
});

test('omits empty metadata and values', () => {
    const { container } = render(STTableRowTitle, { props: { title: 'Activiteit' } });
    expect(container.textContent).toBe('Activiteit');
    expect(container.querySelector('.value, .suffix')).toBeNull();
});

test('keeps context next to the value', () => {
    const { container } = render(STTableRowTitle, {
        props: { title: 'Activiteit', suffix: '#12', value: '12/20' },
        slots: { right: () => h('span', { class: 'context' }, 'Open') },
    });
    container.style.width = '360px';
    const title = container.querySelector('.title strong')!;
    const suffix = document.createRange();
    suffix.selectNodeContents(container.querySelector('.suffix')!);
    expect(suffix.getBoundingClientRect().left - title.getBoundingClientRect().right).toBeCloseTo(5);

    const context = container.querySelector('.context')!.getBoundingClientRect();
    const value = container.querySelector('.value')!.getBoundingClientRect();
    expect(context.top).toBeLessThan(value.bottom);
    expect(context.bottom).toBeGreaterThan(value.top);
    expect(context.right).toBeLessThan(value.left);
    expect(value.right).toBeCloseTo(container.getBoundingClientRect().right);

    expect(container.querySelector('.title')?.getAttribute('title')).toBe('Activiteit #12');
    expect(container.textContent?.replace(/\s/g, '')).toBe('Activiteit#12Open12/20');
});

test('truncates a long title inside its own box and keeps the full value visible', () => {
    const props = { title: 'Kookatelier voor kinderen en hun grootouders', suffix: 'Groep B', value: '€ 134,00' };
    const { container } = render(STTableRowTitle, { props });
    container.style.width = '240px';
    const title = container.querySelector('.title strong')!;
    const value = container.querySelector('.value')!;
    expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
    expect(getComputedStyle(title).textOverflow).toBe('ellipsis');
    expect(getComputedStyle(title).overflowX).toBe('hidden');
    expect(container.querySelector('.title')!.getAttribute('title')).toBe(`${props.title} ${props.suffix}`);
    expect(value.textContent).toBe(props.value);
    expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
    expect(value.getBoundingClientRect().left).toBeGreaterThan(title.getBoundingClientRect().right);
    expect(value.getBoundingClientRect().right).toBeCloseTo(container.getBoundingClientRect().right);
});

test.each(['#123456', '12ab34cd'])('keeps the identifier %s visible beside a long name on a phone', (suffix) => {
    const { container } = render(STTableRowTitle, {
        props: { title: 'Alexandra Van den Nieuwenhuysen', suffix, value: '€ 123,45' },
        slots: { left: () => h(STThumbnail, { icon: 'card', size: 'large' }) },
    });
    container.style.width = '240px';
    const name = container.querySelector('.title strong')!;
    const identifier = container.querySelector('.suffix')!;
    const value = container.querySelector('.value')!;
    const text = document.createRange();
    text.selectNodeContents(identifier);
    expect(text.getBoundingClientRect().right).toBeLessThan(value.getBoundingClientRect().left);
    expect(text.getBoundingClientRect().top).toBeGreaterThanOrEqual(name.getBoundingClientRect().bottom);
    expect(name.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
});

test('keeps the name readable with an order number, payment warning and total on a phone', () => {
    const { container } = render(STTableRowTitle, {
        props: { title: 'Alexandra Willems', suffix: '#123456', value: '€ 134,00' },
        slots: { right: () => h(STSecondaryText, { icon: 'warning', variant: 'warning', label: 'Nog € 123,45' }) },
    });
    container.style.width = '220px';
    const name = container.querySelector('.title strong')!.getBoundingClientRect();
    const number = container.querySelector('.suffix')!.getBoundingClientRect();
    const warning = container.querySelector('.st-secondary-text')!;
    const total = container.querySelector('.value')!;
    for (const amount of [warning.lastElementChild!, total]) {
        const range = document.createRange();
        range.selectNodeContents(amount);
        expect.soft(range.getClientRects().length).toBe(1);
    }
    expect.soft(warning.getBoundingClientRect().top).toBeGreaterThanOrEqual(total.getBoundingClientRect().bottom);
    expect(name.width).toBeGreaterThanOrEqual(60);
    expect(number.top).toBeGreaterThanOrEqual(name.bottom);
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
});

test('puts the description beside the thumbnail, and the tags next to the value or below it on a phone', () => {
    const { container } = render(STTableRowTitle, {
        props: { title: '1234567.2612.01', value: '€ 2.812,61' },
        slots: {
            left: () => h(STThumbnail, { icon: 'bank', size: 'large' }),
            description: () => h(STSecondaryText, { label: '22 december 2026' }),
            right: () => [h(STTag, { icon: 'success', label: 'Uitbetaald' }), h(STTag, { icon: 'warning', label: 'Verschil: € 66,23' })],
        },
    });
    const rect = (selector: string) => container.querySelector(selector)!.getBoundingClientRect();

    container.style.width = '900px';
    expect(rect('.st-secondary-text').left).toBe(rect('.title').left);
    expect(rect('.st-secondary-text').left).toBeGreaterThan(rect('.st-thumbnail').right);
    expect(rect('.st-secondary-text').top).toBeGreaterThanOrEqual(rect('.title').bottom);
    expect(rect('.tags').right).toBeLessThan(rect('.value').left);
    expect(rect('.st-table-row-title').height).toBeLessThan(45);

    container.style.width = '350px';
    expect(rect('.tags').top).toBeGreaterThanOrEqual(rect('.value').bottom);
    expect(rect('.tags').right).toBeCloseTo(rect('.value').right);
    const title = container.querySelector('.title strong')!;
    expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
});
