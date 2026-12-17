import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STSummary from './STSummary.vue';

test('omits empty metadata and values', () => {
    const { container } = render(STSummary, { props: { title: 'Activiteit' } });
    expect(container.textContent).toBe('Activiteit');
    expect(container.querySelector('.footer, .value, .suffix')).toBeNull();
});

test('keeps context next to the value and metadata after the details', () => {
    const { container } = render(STSummary, {
        props: { title: 'Activiteit', suffix: '#12', value: '12/20' },
        slots: { right: 'Open', default: 'Zaterdag', footer: 'Gent' },
    });
    expect(container.querySelector('.title')?.getAttribute('title')).toBe('Activiteit #12');
    expect(container.textContent?.replace(/\s/g, '')).toBe('Activiteit#12Open12/20ZaterdagGent');
});
