import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';
import OrderHint from './OrderHint.vue';

/**
 * A page of 400px high with a text, a form of 600px and its button. Like every page, it has padding at the bottom, and
 * places the hint over that padding.
 */
async function renderPage(options: { text: number; safeArea?: number }) {
    const target = ref<HTMLElement | null>(null);
    const formStart = ref<HTMLElement | null>(null);
    render(defineComponent({
        setup: () => () => h('div', { style: { 'height': '400px', '--st-safe-area-bottom': `${options.safeArea ?? 0}px` } }, [
            h('main', { style: { height: '100%', boxSizing: 'border-box', overflowY: 'auto', paddingBottom: '60px' } }, [
                h('div', { style: { height: `${options.text}px` } }),
                h('div', { ref: formStart, style: { height: '600px' } }, [h('input', { style: { display: 'block', marginTop: '300px', height: '40px' } })]),
                h('button', { ref: target, type: 'button', style: { display: 'block', height: '40px' } }, 'Bestellen'),
                h(OrderHint, { text: 'Bestellen', target: target.value, wholeTarget: true, getFormStart: () => formStart.value, style: { bottom: '-60px' } }),
            ]),
        ]),
    }));
    await vi.waitFor(() => expect(target.value).not.toBeNull());
    const main = document.querySelector('main')!;
    const hint = document.querySelector<HTMLElement>('.order-hint')!;
    return { main, hint, target: target.value!, formStart: formStart.value! };
}

const isVisible = (hint: HTMLElement) => hint.classList.contains('visible');

test('scrolls to the start of the form first, and then to its button', async () => {
    const { main, hint, target, formStart } = await renderPage({ text: 1000 });
    const top = main.getBoundingClientRect().top;
    await vi.waitFor(() => expect(isVisible(hint)).toBe(true));

    hint.querySelector('button')!.click();
    await vi.waitFor(() => expect(formStart.getBoundingClientRect().top).toBeCloseTo(top, 0), { timeout: 3000 });
    expect(isVisible(hint)).toBe(true);

    hint.querySelector('button')!.click();
    await vi.waitFor(() => expect(isVisible(hint)).toBe(false), { timeout: 3000 });
    expect(target.getBoundingClientRect().bottom).toBeLessThanOrEqual(main.getBoundingClientRect().bottom);
});

test('keeps a field above the hint when the browser scrolls to it', async () => {
    const { main, hint } = await renderPage({ text: 1000 });
    await vi.waitFor(() => expect(isVisible(hint)).toBe(true));

    const input = main.querySelector('input')!;
    input.scrollIntoView({ block: 'nearest' });
    expect(isVisible(hint)).toBe(true);
    expect(input.getBoundingClientRect().bottom).toBeLessThanOrEqual(hint.querySelector('button')!.getBoundingClientRect().top);
});

test('does not move the page when the browser scrolls to the hint itself', async () => {
    const { main, hint } = await renderPage({ text: 1000 });
    await vi.waitFor(() => expect(isVisible(hint)).toBe(true));

    hint.querySelector('button')!.scrollIntoView({ block: 'nearest' });
    expect(main.scrollTop).toBe(0);
});

test('stays until the button is above the safe area', async () => {
    const { main, hint, target } = await renderPage({ text: 1000, safeArea: 34 });
    await vi.waitFor(() => expect(isVisible(hint)).toBe(true));

    // The whole button is on the screen, but partly in the safe area
    main.scrollTop += target.getBoundingClientRect().bottom - main.getBoundingClientRect().bottom + 20;
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(isVisible(hint)).toBe(true);

    main.scrollTop += 34;
    await vi.waitFor(() => expect(isVisible(hint)).toBe(false));
});

test('does nothing while the page is hidden', async () => {
    const { main, hint } = await renderPage({ text: 1000 });
    await vi.waitFor(() => expect(isVisible(hint)).toBe(true));

    const parent = main.parentElement!;
    const observe = vi.spyOn(IntersectionObserver.prototype, 'observe');
    // Like KeepAlive: the elements still exist, but are not part of the page
    main.remove();
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(observe).not.toHaveBeenCalled();
    observe.mockRestore();

    parent.append(main);
    main.scrollTop = main.scrollHeight;
    await vi.waitFor(() => expect(isVisible(hint)).toBe(false));
});

test('points to a button that was replaced while the page was hidden', async () => {
    const target = ref<HTMLElement | null>(null);
    render(defineComponent({
        setup: () => () => h('div', { style: { height: '400px' } }, [
            h('main', { style: { height: '100%', overflowY: 'auto' } }, [
                h('div', { style: { height: '1000px' } }),
                h('div', { class: 'buttons' }),
                h(OrderHint, { text: 'Bestellen', target: target.value, wholeTarget: true, style: { bottom: '0' } }),
            ]),
        ]),
    }));
    const main = document.querySelector('main')!;
    const parent = main.parentElement!;
    main.remove();

    const button = document.createElement('button');
    button.textContent = 'Bestellen';
    main.querySelector('.buttons')!.append(button);
    target.value = button;
    await new Promise(resolve => setTimeout(resolve, 100));

    parent.append(main);
    const hint = main.querySelector<HTMLElement>('.order-hint')!;
    await vi.waitFor(() => expect(isVisible(hint)).toBe(true));
    // Knows the space below the hint again: the button is on the screen, but too close to the bottom
    main.scrollTop += button.getBoundingClientRect().bottom - main.getBoundingClientRect().bottom + 5;
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(isVisible(hint)).toBe(true);
});
