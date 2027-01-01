import { installWebEnvironment } from '@stamhoofd/web-environment/WebEnvironment';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { App } from 'vue';
import { h } from 'vue';
import { ContextMenu } from '#overlays/ContextMenu.ts';
import type { SecondaryViewAction } from './viewActions.ts';
import ViewActionsToolbar from './ViewActionsToolbar.vue';
import ViewNavigationBar from './ViewNavigationBar.vue';

const main: SecondaryViewAction = { name: 'Beoordelen', placement: 'main', action: vi.fn() };
const edit: SecondaryViewAction = { name: 'Bewerken', placement: 'icon', icon: 'edit', action: vi.fn() };
const remove: SecondaryViewAction = { name: 'Verwijderen', icon: 'trash', destructive: true, action: vi.fn() };

function renderActions(actions: SecondaryViewAction[], { phone }: { phone: boolean }) {
    return render(() => h('div', [
        h('div', { id: 'top' }, h(ViewNavigationBar, { title: 'Kampmelding', actions } as any)),
        h('div', { id: 'bottom' }, h(ViewActionsToolbar, { actions })),
    ]), {
        global: {
            provide: { reactive_navigation_pop: vi.fn(), reactive_navigation_dismiss: vi.fn() },
            config: { globalProperties: { $t: (key: string) => key } as any },
            plugins: [{ install: (app: App) => installWebEnvironment(app, { os: phone ? 'iOS' : 'web', isNative: false, isPhone: phone, isMobile: phone, isTouch: phone }) }],
            directives: { tooltip: {} },
        },
    });
}

function renderBars(actions: SecondaryViewAction[], options: { phone: boolean }) {
    const { container } = renderActions(actions, options);
    const has = (bar: string) => ({
        main: container.querySelector(bar)!.textContent!.includes('Beoordelen'),
        icon: !!container.querySelector(`${bar} [aria-label="Bewerken"]`),
        menu: !!container.querySelector(`${bar} [data-testid="view-actions-more"]`),
    });
    return { top: has('#top'), bottom: has('#bottom') };
}

test.each([{ phone: false }, { phone: true }])('only the main button is at the bottom (phone: $phone)', ({ phone }) => {
    expect(renderBars([main, edit, remove], { phone })).toEqual({
        top: { main: false, icon: true, menu: true },
        bottom: { main: true, icon: false, menu: false },
    });
});

test.each([{ phone: false }, { phone: true }])('there is no toolbar without a main button (phone: $phone)', ({ phone }) => {
    const { container } = renderActions([edit, remove], { phone });
    expect(container.querySelector('#bottom')!.childElementCount).toBe(0);
});

test('an action can open a submenu', async () => {
    const show = vi.spyOn(ContextMenu.prototype, 'show').mockImplementation(async function (this: ContextMenu) {
        return this;
    });
    const childMenu = new ContextMenu([]);
    const { container } = renderActions([{ name: 'Profielfoto', icon: 'camera', childMenu }, remove], { phone: true });

    container.querySelector<HTMLElement>('[data-testid="view-actions-more"]')!.click();

    await vi.waitFor(() => expect(show).toHaveBeenCalledOnce());
    expect((show.mock.contexts[0] as ContextMenu).items.map(group => group.map(item => [item.name, item.childMenu]))).toEqual([
        [['Profielfoto', childMenu]],
        [['Verwijderen', null]],
    ]);
    show.mockRestore();
});

test('an action that is not enabled is not shown', () => {
    expect(renderBars([{ ...main, enabled: false }, { ...edit, enabled: false }, remove], { phone: false })).toEqual({
        top: { main: false, icon: false, menu: true },
        bottom: { main: false, icon: false, menu: false },
    });
});
