import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { page } from 'vitest/browser';
import { defineComponent, h } from 'vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import { ContextMenu, ContextMenuItem } from './ContextMenu';

type Platform = 'iOS' | 'android' | 'web';

/** A button that opens a menu with a submenu. */
async function openMenu(platform: Platform) {
    await page.viewport(390, 700);
    const action = vi.fn();
    const menu = () => new ContextMenu([
        [new ContextMenuItem({ name: 'Bewerken' })],
        [new ContextMenuItem({
            name: 'Exporteren naar',
            icon: 'download',
            childMenu: new ContextMenu([[new ContextMenuItem({ name: 'Excel', action }), new ContextMenuItem({ name: 'PDF' })]]),
        })],
        [new ContextMenuItem({
            name: 'Verplaatsen naar',
            disabled: true,
            childMenu: new ContextMenu([[new ContextMenuItem({ name: 'Wachtlijst' })]]),
        })],
    ]);
    const view = defineComponent({
        render: () => h('button', {
            style: 'position: absolute; top: 40px; left: 20px; width: 60px; height: 40px',
            onClick: (event: MouseEvent) => menu().show({ button: event.currentTarget as HTMLElement }),
        }, 'Meer'),
    });
    render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(view, {}) },
        global: {
            config: { globalProperties: { STAMHOOFD, $OS: platform, $isIOS: platform === 'iOS', $isAndroid: platform === 'android', $isMobile: true } as any },
            directives: { tooltip: {} },
        },
    });
    await page.getByRole('button', { name: 'Meer' }).click();
    await expect.poll(() => getMenus()).toHaveLength(1);
    await finishAnimations();
    return { action, button: page.getByRole('button', { name: 'Meer' }).element() as HTMLElement };
}

function getMenus() {
    return [...document.querySelectorAll<HTMLElement>('.context-menu')];
}

function getItem(name: string) {
    return [...document.querySelectorAll<HTMLElement>('[data-testid=context-menu-item]')].find(item => item.textContent?.includes(name))!;
}

function getHeader() {
    return document.querySelector<HTMLElement>('.context-menu-header');
}

async function finishAnimations() {
    await Promise.all(getMenus().flatMap(menu => menu.getAnimations({ subtree: true })).map(animation => animation.finished.catch(() => undefined)));
}

async function openSubmenu() {
    getItem('Exporteren naar').click();
    await expect.poll(() => getHeader()?.textContent?.trim()).toBe('Exporteren naar');
}

test('the iOS menu opens over its button, which is marked until the menu closes', async () => {
    const { button } = await openMenu('iOS');

    expect(getMenus()[0].getBoundingClientRect().top).toBeCloseTo(button.getBoundingClientRect().top, 0);
    expect(button.classList.contains('open-context-menu')).toBe(true);

    document.querySelector<HTMLElement>('.context-menu-container')!.click();
    await expect.poll(() => getMenus()).toHaveLength(0);
    expect(button.classList.contains('open-context-menu')).toBe(false);
});

test('the iOS submenu opens over the menu, and its header goes back', async () => {
    const { button } = await openMenu('iOS');
    const row = getItem('Exporteren naar').getBoundingClientRect();
    await openSubmenu();
    await finishAnimations();

    expect(getMenus()).toHaveLength(2);
    // The header lies over the row that opened the submenu
    expect(getHeader()!.getBoundingClientRect().top).toBeCloseTo(row.top, 0);

    getHeader()!.click();
    await expect.poll(() => getMenus()).toHaveLength(1);
    expect(getItem('Bewerken')).toBeDefined();
    expect(button.classList.contains('open-context-menu')).toBe(true);

    // The same submenu opens again
    await openSubmenu();
    expect(getMenus()).toHaveLength(2);
});

test('a tap on the iOS menu behind a submenu goes back without choosing the item', async () => {
    await openMenu('iOS');
    await openSubmenu();

    getItem('Bewerken').click();
    await expect.poll(() => getMenus()).toHaveLength(1);
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(getMenus()).toHaveLength(1);
});

test('the Android submenu takes the place of the menu, with the item as its title', async () => {
    const { button } = await openMenu('android');
    const place = getMenus()[0].getBoundingClientRect();
    expect(place.top).toBeCloseTo(button.getBoundingClientRect().bottom, 0);

    await openSubmenu();
    await expect.poll(() => getMenus()).toHaveLength(1);
    await finishAnimations();
    const submenu = getMenus()[0].getBoundingClientRect();
    expect(submenu.top).toBeCloseTo(place.top, 0);
    expect(submenu.left).toBeCloseTo(place.left, 0);
    expect(button.classList.contains('open-context-menu')).toBe(true);
});

test.each<Platform>(['iOS', 'android'])('a disabled item does not open its submenu on %s', async (platform) => {
    await openMenu(platform);

    getItem('Verplaatsen naar').click();
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(getMenus()).toHaveLength(1);
    expect(getHeader()).toBeNull();
});

test('the item that is tapped to go back on iOS is not highlighted', async () => {
    await openMenu('iOS');
    await openSubmenu();

    // Not the first item: that one lies under the mouse that opened the menu
    getItem('Verplaatsen naar').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    getItem('Verplaatsen naar').click();
    await expect.poll(() => getMenus()).toHaveLength(1);
    expect(getItem('Verplaatsen naar').classList.contains('hover')).toBe(false);
});

test('the button is no longer marked after a submenu replaced the menu on a small desktop window', async () => {
    const { button } = await openMenu('web');

    getItem('Exporteren naar').click();
    await expect.poll(() => getItem('Excel')).toBeDefined();
    await expect.poll(() => getMenus()).toHaveLength(1);
    getItem('Excel').click();
    await expect.poll(() => getMenus()).toHaveLength(0);
    expect(button.classList.contains('open-context-menu')).toBe(false);
});

test.each<Platform>(['iOS', 'android'])('choosing an item of a submenu closes all menus on %s', async (platform) => {
    const { action, button } = await openMenu(platform);
    await openSubmenu();

    getItem('Excel').click();
    await expect.poll(() => action.mock.calls.length).toBe(1);
    await expect.poll(() => getMenus()).toHaveLength(0);
    expect(button.classList.contains('open-context-menu')).toBe(false);
});
