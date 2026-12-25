import '@stamhoofd/scss/base/dark-modus.scss';
import '@stamhoofd/scss/components/checkbox.scss';
import '@stamhoofd/scss/components/errors.scss';
import '@stamhoofd/scss/components/icons.scss';
import '@stamhoofd/scss/elements/body.scss';
import { describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STProgressRing from '../src/feedback/STProgressRing.vue';
import STSpinner from '../src/feedback/STSpinner.vue';
import STCheckbox from '../src/inputs/STCheckbox.vue';
import STRadio from '../src/inputs/STRadio.vue';
import STTableRow from '../src/layout/STTableRow.vue';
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

        expect(blue.l).toBeCloseTo(theme.dark ? 0.6375 : 0.4734, 3);
        expect(lightBlue.l).toBeCloseTo(theme.dark ? 0.8220 : 0.7181, 3);
        expect(yellow.l).toBeCloseTo(theme.dark ? 0.8220 : 0.7181, 3);
        expect(gray.l).toBeCloseTo(theme.dark ? 0.6880 : 0.5644, 3);
        expect(veryLight.l).toBeCloseTo(theme.dark ? 0.9514 : 0.7628, 3);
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

    test('give a selected checkbox and radio button the same color as an icon', async () => {
        await useTheme(theme);
        const { container } = render(() => [
            h(STIcon, { name: 'clock', variant: 'primary' }),
            h(STCheckbox, { modelValue: true }),
            h(STCheckbox, { indeterminate: true }),
            h(STRadio, { modelValue: 'a', value: 'a' }),
        ]);
        const icon = getComputedStyle(container.querySelector('.st-icon')!).color;
        const boxes = [...container.querySelectorAll('label > div > div:first-child')].map(box => getComputedStyle(box));

        expect(boxes).toHaveLength(3);
        for (const box of boxes) {
            expect([box.backgroundColor, box.borderTopColor]).toEqual([icon, icon]);
        }
    });

    test('give lines, rings and borders the same color as an icon', async () => {
        await useTheme(theme);
        const { container } = render(() => [
            h(STIcon, { name: 'clock', variant: 'primary' }),
            h(STProgressRing, { radius: 10, stroke: 3, progress: 0.5 }),
            h(STSpinner),
            h(STTableRow, { contextual: true }),
            h(STCheckbox, { modelValue: false }),
        ]);
        const style = (selector: string) => getComputedStyle(container.querySelector(selector)!);
        const icon = style('.st-icon').color;

        expect(style('.st-progress-ring > .bar').stroke).toBe(icon);
        expect(style('.spinner circle').stroke).toBe(icon);
        expect(style('.contextual').boxShadow).toContain(icon);

        await userEvent.keyboard('[Tab]');
        expect(document.activeElement).toBe(container.querySelector('input[type=checkbox]'));
        expect(style('label > div > div:first-child').outlineColor).toBe(icon);
    });

    test('are not used for a disabled checkbox', async () => {
        await useTheme(theme);
        const { container } = render(() => [
            h(STIcon, { name: 'clock', variant: 'primary' }),
            h(STCheckbox, { modelValue: true, disabled: true }),
            h(STCheckbox, { indeterminate: true, disabled: true }),
        ]);
        const icon = getComputedStyle(container.querySelector('.st-icon')!).color;
        const [checked, indeterminate] = [...container.querySelectorAll('label > div > div:first-child')].map(box => getComputedStyle(box).backgroundColor);

        expect(checked).not.toBe(icon);
        expect(indeterminate).toBe(checked);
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

// A color outside the range of a screen is shown with another hue
test.each(themes.filter(theme => theme.dark))('the colors of icons fit on a screen: $name', async (theme) => {
    await useTheme(theme);
    const variants = ['primary', 'secondary', 'tertiary', 'success', 'error', 'warning'] as const;
    const { container } = render(() => variants.map(variant => h(STIcon, { name: 'clock', variant })));
    const probe = document.createElement('div');
    container.append(probe);

    for (const icon of container.querySelectorAll('.st-icon')) {
        probe.style.color = `color(from ${getComputedStyle(icon).color} srgb r g b)`;
        const channels = /^color\(srgb (\S+) (\S+) (\S+)\)$/.exec(getComputedStyle(probe).color)!.slice(1).map(Number);
        expect(Math.min(...channels)).toBeGreaterThan(-0.05);
        expect(Math.max(...channels)).toBeLessThan(1.05);
    }
});
