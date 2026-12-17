import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STSummary from './STSummary.vue';

test('omits empty metadata and values', () => {
    const { container } = render(STSummary, { props: { title: 'Activiteit' } });
    expect(container.textContent).toBe('Activiteit');
    expect(container.querySelector('.footer, .value, .suffix')).toBeNull();
});

test('keeps context next to the value and metadata after the details', () => {
    const { container } = render(STSummary, {
        props: { title: 'Activiteit', suffix: '#12', value: '12/20' },
        slots: { right: () => h('span', { class: 'context' }, 'Open'), default: 'Zaterdag', footer: 'Gent' },
    });
    container.style.width = '360px';
    const context = container.querySelector('.context')!.getBoundingClientRect();
    const value = container.querySelector('.value')!.getBoundingClientRect();
    expect(context.top).toBeLessThan(value.bottom);
    expect(context.bottom).toBeGreaterThan(value.top);
    expect(context.right).toBeLessThan(value.left);
    expect(value.right).toBeCloseTo(container.getBoundingClientRect().right);

    expect(container.querySelector('.title')?.getAttribute('title')).toBe('Activiteit #12');
    expect(container.textContent?.replace(/\s/g, '')).toBe('Activiteit#12Open12/20ZaterdagGent');
});
