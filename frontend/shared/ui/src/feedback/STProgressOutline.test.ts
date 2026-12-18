import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STProgressOutline from './STProgressOutline.vue';

test.each([
    [-20, '100'],
    [0, '100'],
    [40, '60'],
    [99, '1'],
])('progress %i leaves a dash offset of %s', (progress, offset) => {
    const { container } = render(STProgressOutline, { props: { progress }, slots: { default: 'Inhoud' } });
    const svg = container.querySelector('.progress-outline-svg')!;

    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.querySelector('rect.bar')!.getAttribute('stroke-dashoffset')).toBe(offset);
    expect(container.textContent).toBe('Inhoud');
});

test('removes the outline at 100', async () => {
    const screen = render(STProgressOutline, { props: { progress: 50 }, slots: { default: 'Inhoud' } });
    await screen.rerender({ progress: 100 });

    await expect.poll(() => screen.container.querySelector('.progress-outline-svg')).toBeNull();
    expect(screen.container.textContent).toBe('Inhoud');
});
