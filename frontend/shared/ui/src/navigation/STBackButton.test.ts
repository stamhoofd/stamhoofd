import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { setTestDevice } from '../../tests/environment.ts';
import STBackButton from './STBackButton.vue';

test('shows the translated text in a large browser window', () => {
    setTestDevice({ platform: 'web', phone: false, width: 1200 });
    const screen = render(STBackButton);
    expect(screen.container.querySelector('button')?.textContent?.trim()).toBe('Terug');
});

test.each(['iOS', 'android', 'web'] as const)('only shows an arrow in a small window on %s', (platform) => {
    setTestDevice({ platform, phone: platform !== 'web', width: 400 });
    const screen = render(STBackButton);

    const button = screen.container.querySelector('button')!;
    expect(button.classList.contains('arrow-back')).toBe(true);
    expect(button.textContent?.trim()).toBe('');
    expect(button.getAttribute('aria-label')).toBe('Terug');
});
