import '@stamhoofd/scss/base/dark-modus.scss';
import '@stamhoofd/scss/components/errors.scss';
import '@stamhoofd/scss/components/icons.scss';
import '@stamhoofd/scss/elements/body.scss';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STIcon from '../src/typography/STIcon.vue';
import { themes, useTheme } from './theme.ts';

/** The lightness, chroma and hue of an icon with this color. */
function renderIcons(colors: string[], parentClass?: string) {
    const { container } = render(() => colors.map(color => h('div', { style: '--color-warning: ' + color, class: parentClass }, h(STIcon, { name: 'clock', variant: 'warning' }))));
    return [...container.querySelectorAll('.st-icon')].map((icon) => {
        const [l, c, hue] = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(getComputedStyle(icon).color)!.slice(1).map(Number);
        return { l, c, hue };
    });
}

describe.each(themes)('colors on the background: $name', (theme) => {
    test('are darker in light mode, most for a light color, and lighter in dark mode, most for a dark color', async () => {
        await useTheme(theme);
        const [blue, lightBlue, yellow, gray, veryLight] = renderIcons(['oklch(0.5 0.26 263)', 'oklch(0.8 0.12 228)', 'oklch(0.8 0.17 73)', 'oklch(0.6 0 73)', 'oklch(0.95 0.05 220)']);

        expect(blue.l).toBeCloseTo(theme.dark ? 0.6875 : 0.4734, 3);
        expect(lightBlue.l).toBeCloseTo(theme.dark ? 0.8300 : 0.7181, 3);
        expect(yellow.l).toBeCloseTo(theme.dark ? 0.8300 : 0.7181, 3);
        expect(gray.l).toBeCloseTo(theme.dark ? 0.7200 : 0.5644, 3);
        expect(veryLight.l).toBeCloseTo(theme.dark ? 0.9519 : 0.7628, 3);
    });

    test('keep their hue, only yellow turns a little to orange in light mode', async () => {
        await useTheme(theme);
        const [yellow, paleYellow, green, red, blue] = renderIcons(['oklch(0.7 0.17 73)', 'oklch(0.7 0.05 73)', 'oklch(0.7 0.17 153)', 'oklch(0.6 0.23 21)', 'oklch(0.5 0.26 263)']);

        expect(yellow.hue).toBeCloseTo(theme.dark ? 73 : 64.9, 1);
        expect(paleYellow.hue).toBeCloseTo(theme.dark ? 73 : 70.6, 1);
        expect(green.hue).toBeCloseTo(theme.dark ? 153 : 152.7, 1);
        expect(red.hue).toBeCloseTo(21, 1);
        expect(blue.hue).toBeCloseTo(263, 1);
    });

    test('stay the same on a colored surface', async () => {
        await useTheme(theme);
        const [yellow] = renderIcons(['oklch(0.7 0.17 73)'], 'info-box');
        // The class of the v-color directive, which calculates all dark colors again
        const [ownColor] = renderIcons(['oklch(0.7 0.17 73)'], 'info-box st-color-directive');

        expect(yellow).toEqual({ l: 0.7, c: 0.17, hue: 73 });
        expect(ownColor).toEqual({ l: 0.7, c: 0.17, hue: 73 });
    });
});
