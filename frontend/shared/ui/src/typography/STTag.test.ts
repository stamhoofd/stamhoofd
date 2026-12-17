import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STTag from './STTag.vue';

test('keeps the full label and hides the decorative icon from assistive technology', () => {
    const label = 'Afhalen aan de hoofdingang van het ontmoetingscentrum';
    const { container } = render(STTag, { props: { icon: 'location', label } });

    expect(container.textContent).toBe(label);
    expect(container.querySelector('.text')?.getAttribute('title')).toBe(label);
    expect(container.querySelector('.icon.location')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('[data-variant]')).toBeNull();
});

test('applies the requested color only to the icon', () => {
    const { container } = render(STTag, { props: { icon: 'clock', variant: 'secondary', label: 'In behandeling' } });

    expect(container.querySelectorAll('[data-variant]')).toHaveLength(1);
    expect(container.querySelector('.icon.clock[data-variant="secondary"]')).not.toBeNull();
});
