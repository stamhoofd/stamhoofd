import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { nextTick } from 'vue';
import STTooltip from './STTooltip.vue';

let size: { width: number; height: number };

beforeEach(async () => {
    size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(800, 600);
});

afterEach(async () => {
    await page.viewport(size.width, size.height);
});

const long = 'Deze leden hebben nog een openstaand bedrag. Je kan hen een herinnering sturen via e-mail, of het bedrag manueel als betaald markeren.';

/** The tooltip moves to its position right after it is mounted and measured. */
async function show(props: { label: string; x: number; y: number; anchorHeight?: number }) {
    const screen = render(STTooltip, { props });
    await nextTick();
    return screen;
}

function rect(screen: { container: Element }) {
    return screen.container.querySelector('.st-tooltip')!.getBoundingClientRect();
}

test('shows its text as a tooltip that takes no clicks', async () => {
    const screen = await show({ label: 'Bewerken', x: 100, y: 200 });
    const tooltip = screen.getByRole('tooltip');

    expect(tooltip.element().textContent).toBe('Bewerken');
    expect(getComputedStyle(tooltip.element()).pointerEvents).toBe('none');
});

test('starts at its position and grows out of it', async () => {
    const screen = await show({ label: 'Bewerken', x: 100, y: 200 });

    expect(rect(screen).left).toBe(100);
    expect(rect(screen).top).toBe(200);
    expect(screen.container.querySelector<HTMLElement>('.st-tooltip')!.style.transformOrigin).toBe('0% 0%');
});

test('is at most 350 px wide', async () => {
    const screen = await show({ label: long, x: 100, y: 100 });

    expect(rect(screen).width).toBe(350);
    expect(rect(screen).left).toBe(100);
});

test('keeps 15 px from the edges of the window', async () => {
    const screen = await show({ label: 'Bewerken', x: 0, y: 0 });

    expect(rect(screen).left).toBe(15);
    expect(rect(screen).top).toBe(15);
});

test('moves left without room on the right, at its full width', async () => {
    const screen = await show({ label: long, x: 700, y: 100 });

    expect(rect(screen).width).toBe(350);
    expect(rect(screen).right).toBe(800 - 15);
    expect(rect(screen).top).toBe(100);
});

test('moves up without room below', async () => {
    const screen = await show({ label: 'Bewerken', x: 100, y: 590 });

    expect(rect(screen).bottom).toBe(600 - 15);
});

test('moves above its element without room below', async () => {
    const screen = await show({ label: 'Bewerken', x: 100, y: 590, anchorHeight: 40 });

    expect(rect(screen).bottom).toBe(550);
    expect(screen.container.querySelector<HTMLElement>('.st-tooltip')!.style.transformOrigin).toBe('0% 100%');
});

test('is never wider than the window', async () => {
    await page.viewport(320, 600);
    const screen = await show({ label: long, x: 100, y: 100 });

    expect(rect(screen).left).toBe(15);
    expect(rect(screen).width).toBe(290);
});
