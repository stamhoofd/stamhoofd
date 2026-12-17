import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STTag from '#typography/STTag.vue';
import STListItemSummary from './STListItemSummary.vue';

test('omits empty metadata and values', () => {
    const { container } = render(STListItemSummary, { props: { title: 'Activiteit' } });
    expect(container.textContent).toBe('Activiteit');
    expect(container.querySelector('.footer, .value, .suffix')).toBeNull();
});

test('keeps context next to the value and metadata after the details', () => {
    const { container } = render(STListItemSummary, {
        props: { title: 'Activiteit', suffix: '#12', value: '12/20' },
        slots: { right: () => h('span', { class: 'context' }, 'Open'), default: 'Zaterdag', footer: 'Gent' },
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
    expect(container.textContent?.replace(/\s/g, '')).toBe('Activiteit#12Open12/20ZaterdagGent');
});

test('wraps metadata onto another line when the tags do not fit together', () => {
    const { container } = render(STListItemSummary, {
        props: { title: 'Activiteit' },
        slots: {
            footer: () => [
                h(STTag, { icon: 'location', label: 'Ontmoetingscentrum' }),
                h(STTag, { icon: 'date-time', label: 'Zaterdag 14 december' }),
            ],
        },
    });
    container.style.width = '200px';
    const [first, second] = container.querySelectorAll('.st-tag');
    expect(second!.getBoundingClientRect().top).toBeGreaterThanOrEqual(first!.getBoundingClientRect().bottom);
});

test('truncates a long title inside its own box and keeps the full value visible', () => {
    const props = { title: 'Kookatelier voor kinderen en hun grootouders', suffix: 'Groep B', value: '€ 134,00' };
    const { container } = render(STListItemSummary, { props });
    container.style.width = '240px';
    const title = container.querySelector('.title')!;
    const value = container.querySelector('.value')!;
    expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
    expect(getComputedStyle(title).textOverflow).toBe('ellipsis');
    expect(getComputedStyle(title).overflowX).toBe('hidden');
    expect(title.getAttribute('title')).toBe(`${props.title} ${props.suffix}`);
    expect(value.textContent).toBe(props.value);
    expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
    expect(value.getBoundingClientRect().left).toBeGreaterThan(title.getBoundingClientRect().right);
    expect(value.getBoundingClientRect().right).toBeCloseTo(container.getBoundingClientRect().right);
});
