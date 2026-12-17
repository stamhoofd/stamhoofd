import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { setTestDevice } from '../../tests/environment.ts';
import STBackButton from './STBackButton.vue';

test('shows the translated text in a browser', () => {
    const screen = render(STBackButton);
    expect(screen.container.querySelector('button')?.textContent?.trim()).toBe('Terug');
});

test.each(['iOS', 'android'] as const)('only shows an arrow on %s', (platform) => {
    setTestDevice({ platform, phone: true });
    const screen = render(STBackButton);

    const button = screen.container.querySelector('button')!;
    expect(button.classList.contains('arrow-back')).toBe(true);
    expect(button.textContent?.trim()).toBe('');
});
