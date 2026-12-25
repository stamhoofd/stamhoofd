import { installWebEnvironment } from '@stamhoofd/web-environment/WebEnvironment';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { App } from 'vue';
import { h } from 'vue';
import type { SecondaryViewAction } from './viewActions.ts';
import ViewActionsToolbar from './ViewActionsToolbar.vue';
import ViewNavigationBar from './ViewNavigationBar.vue';

const main: SecondaryViewAction = { name: 'Beoordelen', placement: 'main', action: vi.fn() };
const edit: SecondaryViewAction = { name: 'Bewerken', placement: 'icon', icon: 'edit', action: vi.fn() };
const remove: SecondaryViewAction = { name: 'Verwijderen', icon: 'trash', destructive: true, action: vi.fn() };

function renderBars(actions: SecondaryViewAction[], { phone }: { phone: boolean }) {
    const { container } = render(() => h('div', [
        h('div', { id: 'top' }, h(ViewNavigationBar, { title: 'Kampmelding', actions, hasToolbar: true } as any)),
        h('div', { id: 'bottom' }, h(ViewActionsToolbar, { actions })),
    ]), {
        global: {
            provide: { reactive_navigation_pop: vi.fn(), reactive_navigation_dismiss: vi.fn() },
            config: { globalProperties: { $t: (key: string) => key } as any },
            plugins: [{ install: (app: App) => installWebEnvironment(app, { os: phone ? 'iOS' : 'web', isNative: false, isPhone: phone, isMobile: phone, isTouch: phone }) }],
            directives: { tooltip: {} },
        },
    });
    const has = (bar: string) => ({
        main: container.querySelector(bar)!.textContent!.includes('Beoordelen'),
        icon: !!container.querySelector(`${bar} [aria-label="Bewerken"]`),
        menu: !!container.querySelector(`${bar} [data-testid="view-actions-more"]`),
    });
    return { top: has('#top'), bottom: has('#bottom') };
}

test('on a desktop only the main action is at the bottom', () => {
    expect(renderBars([main, edit, remove], { phone: false })).toEqual({
        top: { main: false, icon: true, menu: true },
        bottom: { main: true, icon: false, menu: false },
    });
});

test('on a phone all actions are at the bottom', () => {
    expect(renderBars([main, edit, remove], { phone: true })).toEqual({
        top: { main: false, icon: false, menu: false },
        bottom: { main: true, icon: true, menu: true },
    });
});

test('on a phone a menu on its own stays at the top', () => {
    expect(renderBars([remove], { phone: true })).toEqual({
        top: { main: false, icon: false, menu: true },
        bottom: { main: false, icon: false, menu: false },
    });
});

test('an action that is not enabled is not shown', () => {
    expect(renderBars([{ ...main, enabled: false }, remove], { phone: false })).toEqual({
        top: { main: false, icon: false, menu: true },
        bottom: { main: false, icon: false, menu: false },
    });
});
