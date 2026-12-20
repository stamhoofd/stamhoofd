import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { defineComponent, h } from 'vue';
import { renderInModalStack } from '../../tests/helpers/openFilterSheet';
import { AsyncComponent, loadAsyncComponent, PromiseComponent } from './AsyncComponent';
import { usePresentLoaded } from './usePresentLoaded';

const Loaded = defineComponent({
    props: { text: { type: String, default: 'Geladen' } },
    setup: props => () => h('p', { 'data-testid': 'loaded' }, props.text),
});

const loaded = () => AsyncComponent(() => Promise.resolve({ default: Loaded }), { text: 'Geladen' });

describe('loadAsyncComponent', () => {
    test('returns the loaded view with the properties of the AsyncComponent and the ones set on it afterwards', async () => {
        const component = loaded();
        const onVnodeUnmounted = () => {};
        component.properties.onVnodeUnmounted = onVnodeUnmounted;

        const view = await loadAsyncComponent(component);

        expect(view.component).toBe(Loaded);
        expect(view.properties).toEqual({ text: 'Geladen', onVnodeUnmounted });
    });

    test('replaces the AsyncComponent root of a NavigationController in place', async () => {
        const controller = new ComponentWithProperties(NavigationController, { root: loaded() });

        expect(await loadAsyncComponent(controller)).toBe(controller);
        expect((controller.properties.root as ComponentWithProperties).component).toBe(Loaded);
    });

    test('keeps a component that is no AsyncComponent, such as a PromiseComponent that can load data', async () => {
        const view = new ComponentWithProperties(Loaded);
        const promiseComponent = PromiseComponent(async () => view);

        expect(await loadAsyncComponent(view)).toBe(view);
        expect(await loadAsyncComponent(promiseComponent)).toBe(promiseComponent);
    });

    test('keeps an AsyncComponent with navigation state that only its loading view passes on', async () => {
        const component = loaded().setCheckRoutes();

        expect(await loadAsyncComponent(component)).toBe(component);
    });

    test('keeps the AsyncComponent when its view loads slowly, so the sheet does not wait long after the click', async () => {
        const component = AsyncComponent(() => new Promise(resolve => setTimeout(() => resolve({ default: Loaded }), 2_000)));
        const start = performance.now();

        expect(await loadAsyncComponent(component)).toBe(component);
        expect(performance.now() - start).toBeLessThan(1_000);
    });

    test('keeps the AsyncComponent when loading fails, so it shows the error', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const component = AsyncComponent(() => Promise.reject(new Error('Kapot')));

        expect(await loadAsyncComponent(component)).toBe(component);
    });
});

describe('usePresentLoaded', () => {
    test('ignores a second call while the first one still loads, so a double click opens one sheet', async () => {
        const results: Promise<boolean[]>[] = [];
        const Opener = defineComponent({
            setup() {
                const presentLoaded = usePresentLoaded();
                const open = () => {
                    const options = () => ({ components: [loaded()], modalDisplayStyle: 'popup' as const });
                    results.push(Promise.all([presentLoaded(options()), presentLoaded(options())]));
                };
                return () => h('button', { type: 'button', onClick: open }, 'Open');
            },
        });
        await renderInModalStack(new ComponentWithProperties(Opener));

        await page.getByRole('button', { name: 'Open' }).click();

        expect(results).toHaveLength(1);
        expect(await results[0]).toEqual([true, false]);
        await expect.element(page.getByTestId('loaded')).toBeVisible();
        expect(document.querySelectorAll('[data-testid="loaded"]')).toHaveLength(1);
    });
});
