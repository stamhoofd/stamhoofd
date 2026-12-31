import '@stamhoofd/scss/main.scss';
import '@stamhoofd/scss/base/dark-modus.scss';
import 'virtual:vite-svg-2-webfont.css';

import SeatingPlanChooser from '@stamhoofd/components/views/SeatingPlanChooser.vue';
import type { SeatingPlan } from '@stamhoofd/structures';
import { ReservedSeat } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';

import { readSeatingPlanFile } from './readSeatingPlanFile.ts';

/**
 * The halls that associations build have to look the same, so these invented ones do too after every change of the code. When a change of the rendering is intended,
 * look at the new images before you commit them: see contributing/testing/seating-plan-snapshots.md.
 */
const files = import.meta.glob<string>('./fixtures/*.plan', { query: '?url', import: 'default', eager: true });

// Fits in the window of the test browser, otherwise the images are scaled
const computer = { width: 1200, height: 700 };
const phone = { width: 390, height: 700 };

/**
 * macOS and Linux draw letters with other libraries, so the same letter has other pixels at its edge. The browser itself draws
 * an outline, which is the same everywhere: in these images every letter has one in its own color, that covers its edge.
 */
const letterEdge = 1.5;
const textStyle = document.createElement('style');

beforeEach(() => {
    // After the tests of another file, the mouse can still be where a tab comes
    document.body.style.pointerEvents = 'none';

    // Without the graphics card, the shapes are the same on every computer
    const getContext = HTMLCanvasElement.prototype.getContext;
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    vi.spyOn(CanvasRenderingContext2D.prototype, 'fillText').mockImplementation(function (this: CanvasRenderingContext2D, ...args) {
        fillText.apply(this, args);
        this.save();
        this.strokeStyle = this.fillStyle;
        this.lineWidth = letterEdge;
        this.lineJoin = 'round';
        this.strokeText(...args);
        this.restore();
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, type: string, options?: object) {
        const context = getContext.call(this, type, { ...options, willReadFrequently: true });
        if (context && 'textRendering' in context) {
            context.textRendering = 'geometricPrecision';
        }
        return context;
    } as typeof getContext);

    // Icons already look the same, and would become too thick
    textStyle.textContent = `
        * { text-rendering: geometricPrecision !important; -webkit-text-stroke: ${letterEdge}px currentColor; }
        .icon { -webkit-text-stroke: 0 !important; }
    `;
    document.head.append(textStyle);

    // The plan moves to a zone at once. The start of the animation is so slow that it can look finished.
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation(query => matchMedia(query.includes('prefers-reduced-motion') ? 'all' : query));
});

afterEach(() => {
    vi.restoreAllMocks();
    textStyle.remove();
    document.body.className = '';
    document.body.style.pointerEvents = '';
});

async function readPlan(url: string) {
    const blob = await (await fetch(url)).blob();
    return await readSeatingPlanFile(new File([blob], 'hall.plan'));
}

/** Two chosen seats and two taken ones in the second row with seats */
function getSeats({ sections: [section] }: SeatingPlan) {
    const row = section.rows.filter(r => r.seatCount)[1];
    return row.seats.filter(s => s.isValidSeat).slice(2, 6).map(s => ReservedSeat.create({ section: section.id, row: row.label, seat: s.label }));
}

async function renderHall(plan: SeatingPlan, { width, height }: typeof computer, theme: 'light' | 'dark') {
    await page.viewport(width, height);
    document.body.className = theme;
    const seats = getSeats(plan);
    const { container } = render(SeatingPlanChooser, {
        props: { seatingPlan: plan, seats: seats.slice(0, 2), reservedSeats: seats.slice(2), amount: 2, setSeats: () => {} },
        global: {
            config: {
                globalProperties: { $t: (globalThis as any).$t, $isMobile: width < 600, formatPriceChange: Formatter.priceChange.bind(Formatter) } as any,
            },
            directives: { tooltip: {} },
        },
    });
    // Like in the view of the webshop, the plan takes all the room
    const view = container as HTMLElement;
    view.dataset.testid = 'hall';
    Object.assign(view.style, { display: 'flex', flexDirection: 'column', boxSizing: 'border-box', width: `${width}px`, minHeight: `${height}px`, padding: '0 var(--st-horizontal-padding)', overflow: 'hidden' });
    // Linux can place a line of text one pixel higher when the font has a part below the line
    for (const face of document.fonts) {
        if (face.family.includes('Metropolis')) {
            Object.assign(face, { ascentOverride: '70%', descentOverride: '0%', lineGapOverride: '0%' });
        }
    }
    await Promise.all(['500', '600', '700'].map(weight => document.fonts.load(`${weight} 14px Metropolis`)));
    await document.fonts.ready;
    // A masterplan is only drawn once it knows its size
    const canvas = container.querySelector('canvas');
    if (canvas) {
        await expect.poll(() => canvas.width).toBeGreaterThan(width / 2 + 150);
    }
}

async function expectSnapshot(name: string, theme: 'light' | 'dark' = 'light') {
    await expect.element(page.getByTestId('hall')).toMatchScreenshot(name, {
        // Small differences between a Mac and the Linux of the CI: about 100 pixels for white letters. One seat that moves 4 pixels
        // is only about 60, but the dark image has the same hall as the light one, that would show it.
        comparatorOptions: { threshold: 0.2, allowedMismatchedPixels: theme === 'dark' ? 200 : 60 },
        timeout: 10_000,
    });
}

/** The name of the file and what is in it. Every test reads the file again, because the views can change the plan. */
const halls = await Promise.all(Object.entries(files).map(async ([path, url]) => {
    const { masterplan, sections } = await readPlan(url);
    return { name: path.split('/').pop()!.replace('.plan', ''), url, zones: masterplan ? sections.map(s => s.name.toString()) : [] };
}));

describe.each(halls)('$name', ({ name, url, zones }) => {
    test.each([
        ['computer', computer, 'light'],
        ['computer-dark', computer, 'dark'],
        ['phone', phone, 'light'],
    ] as const)('the whole hall on a %s looks the same', async (screen, size, theme) => {
        await renderHall(await readPlan(url), size, theme);
        await expectSnapshot(`${name}-${screen}`, theme);
    });

    // A plan without a masterplan has nothing to zoom in on
    test.runIf(zones.length).for(zones)('zone %s on a phone looks the same', async (zone) => {
        await renderHall(await readPlan(url), phone, 'light');
        // Not with the mouse, because the tab would look different below it
        (page.getByRole('tab', { name: zone }).element() as HTMLElement).click();
        await expectSnapshot(`${name}-phone-${Formatter.slug(zone)}`);
    });
});
