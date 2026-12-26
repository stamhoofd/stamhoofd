import '@stamhoofd/scss/base/dark-modus.scss';
import '@stamhoofd/scss/layout/sheet.scss';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import { getThemeColor, themes, usePixelRatio, useTheme } from '../../tests/theme.ts';
import STBottomSheet from './STBottomSheet.vue';
import STContextMenu from './STContextMenu.vue';
import STSheet from './STSheet.vue';

function openBottomSheet() {
    const { container } = render(STBottomSheet, { props: { label: 'Leeftijdsgroep' }, slots: { default: () => 'Inhoud' } });
    return container.querySelector<HTMLElement>('[role=dialog]')!;
}

function openSheet() {
    render(STSheet, { props: { open: true, variant: 'menu', title: 'Sorteren', closeLabel: 'Sluiten' }, slots: { default: () => 'Inhoud' } });
    return document.querySelector<HTMLElement>('.st-sheet')!;
}

async function openContextMenu() {
    const menu = ref<InstanceType<typeof STContextMenu>>();
    render(() => h('div', [
        h('button', { onClick: (event: MouseEvent) => menu.value!.open(event) }, 'Meer'),
        h(STContextMenu, { ref: menu, label: 'Acties', actions: [{ id: 'edit', label: 'Bewerken', icon: 'edit' }] }),
    ]));
    await page.getByRole('button', { name: 'Meer' }).click();
    await expect.element(page.getByRole('button', { name: 'Bewerken' })).toBeVisible();
    return document.querySelector<HTMLElement>('.st-context-menu')!;
}

/** The sheet that the filter menu opens in on a desktop, with the class that usePositionableSheet gives it. */
function openPositionableSheet() {
    const { container } = render(() => h('div', { class: 'positionable-sheet' }, h('div', 'Inhoud')));
    return container.querySelector<HTMLElement>('.positionable-sheet > div')!;
}

const menus = [
    { name: 'positionable sheet', open: openPositionableSheet },
    { name: 'dropdown', open: openSheet },
    { name: 'context menu', open: openContextMenu },
];
const surfaces = [{ name: 'bottom sheet', open: openBottomSheet }, ...menus];

describe.each(themes)('$name', (theme) => {
    test.each(surfaces)('a $name is lighter than the page in dark mode only', async ({ open }) => {
        await useTheme(theme);
        const surface = getComputedStyle(await open());

        expect(surface.backgroundColor).toBe(theme.dark ? 'rgb(41, 41, 41)' : 'rgb(255, 255, 255)');
        if (theme.dark) {
            expect(getThemeColor('--color-background')[0]).toBeLessThan(41);
        }
    });

    test.each([
        ['pressed row', '--color-background-shade-darker'],
        ['field', '--color-input-background'],
        ['border of a field', '--color-border-shade'],
        ['border of a field under the mouse', '--color-primary-gray-light'],
        ['border of an invalid field', '--color-error-border-shade'],
        ['line', '--color-gray-3'],
        ['placeholder', '--color-gray-5'],
        ['colored square', '--color-primary-light'],
        ['tag', '--color-success-background'],
    ])('a %s on a surface becomes lighter with it in dark mode only', async (_, color) => {
        await useTheme(theme);
        const onSurface = getThemeColor(color, openBottomSheet());
        const onPage = getThemeColor(color);

        if (theme.dark) {
            onSurface.forEach((channel, index) => expect(channel).toBeGreaterThan(onPage[index]!));
        } else {
            expect(onSurface).toEqual(onPage);
        }
    });

    test('dims the page behind a sheet more in dark mode', async () => {
        await useTheme(theme);
        const backdrop = theme.dark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(0, 0, 0, 0.25)';

        openBottomSheet();
        expect(getComputedStyle(document.querySelector('[data-testid=bottom-sheet-backdrop]')!).backgroundColor).toBe(backdrop);

        setTestDevice({ platform: 'iOS', phone: true, width: 390, height: 844 });
        expect(getComputedStyle(openSheet(), '::backdrop').backgroundColor).toBe(backdrop);
    });

    test('a bottom sheet has no line around it', async () => {
        await useTheme(theme);
        const surface = getComputedStyle(openBottomSheet());

        expect(surface.borderTopWidth).toBe('0px');
        // Soft: a shadow without blur would be a line
        expect(surface.boxShadow).toBe('rgba(0, 0, 0, 0.08) 0px -1px 4px 0px');
    });

    test.each(menus)('a $name has one line around it', async ({ open }) => {
        await useTheme(theme);
        const menu = getComputedStyle(await open());

        expect(menu.borderTopStyle).toBe('solid');
        expect(menu.borderTopWidth).toBe('1px');
        // A shadow without blur would be a second line
        expect(menu.boxShadow).not.toMatch(/ 0px 0px 0px [1-9]/);
    });
});

test.each(menus)('the line around a $name is half a pixel on a high-density screen', async ({ open }) => {
    await usePixelRatio(2);
    await useTheme(themes[0]);
    const menu = await open();
    // Chromium rounds a border up to a whole pixel when it emulates the ratio, except in a zoomed element
    menu.style.zoom = '2';

    expect(getComputedStyle(menu).borderTopWidth).toBe('0.5px');
});
