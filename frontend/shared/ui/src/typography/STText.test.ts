import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STText from './STText.vue';

test.each([
    [undefined, 'style-description'],
    ['small', 'style-description-small'],
    ['medium', 'style-description'],
    ['large', 'style-description-large'],
] as const)('size %s renders a paragraph with the class %s', (size, className) => {
    const { container } = render(STText, { props: { size }, slots: { default: 'Uitleg' } });
    const paragraph = container.querySelector('p')!;

    expect(paragraph.className).toBe(className);
    expect(paragraph.textContent).toBe('Uitleg');
});
