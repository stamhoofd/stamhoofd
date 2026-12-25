import '@stamhoofd/scss/base/dark-modus.scss';
import '@stamhoofd/scss/components/errors.scss';
import '@stamhoofd/scss/components/icons.scss';
import '@stamhoofd/scss/elements/body.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STIcon from '../src/typography/STIcon.vue';
import { themes, useTheme } from './theme.ts';

function getLightness(element: Element) {
    return Number(/^oklch\(([\d.]+) /.exec(getComputedStyle(element).color)?.[1]);
}

test.each(themes)('colors on the background are a step darker in light mode only, and never on a colored surface: $name', async (theme) => {
    await useTheme(theme);
    const { container } = render(() => [
        h('div', { style: '--color-warning: oklch(0.6 0.1 80)' }, h(STIcon, { name: 'clock', variant: 'warning' })),
        h('div', { style: '--color-warning: oklch(0.95 0.1 80)' }, h(STIcon, { name: 'clock', variant: 'warning' })),
        h('div', { style: '--color-warning: oklch(0.6 0.1 80)', class: 'info-box' }, h(STIcon, { name: 'clock', variant: 'warning' })),
    ]);
    const [normal, veryLight, colored] = [...container.querySelectorAll('.st-icon')].map(getLightness);

    expect(normal).toBeCloseTo(theme.dark ? 0.6 : 0.558, 3);
    expect(veryLight).toBeCloseTo(theme.dark ? 0.95 : 0.75, 3);
    expect(colored).toBeCloseTo(0.6, 3);
});
