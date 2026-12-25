import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ComponentWithProperties, ModalStackComponent, NavigationController } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import type { Locator } from 'vitest/browser';
import { page } from 'vitest/browser';
import type { Component } from 'vue';
import { defineComponent, h, reactive } from 'vue';
import { renderInModalStack } from '../../tests/helpers/openFilterSheet';
import { usePositionableSheet } from '../tables/usePositionableSheet';
import { createPhoneFilterSheet } from './phoneFilterSheet';
import { filterSheetWidth, useEditFilterInGroup } from './components/useEditFilterInGroup';
import UIFilterConditionList from './components/UIFilterConditionList.vue';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { StringFilterBuilder } from './StringUIFilter';

const status = new MultipleChoiceFilterBuilder({
    name: 'Status',
    icon: 'flag',
    options: ['Nieuw', 'Verwerkt'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { status: { $in: FilterWrapperMarker } },
});
const period = new MultipleChoiceFilterBuilder({
    name: 'Werkjaar',
    icon: 'date-range',
    options: ['2024-2025', '2025-2026'].map(name => new MultipleChoiceUIFilterOption(name, name)),
    wrapper: { periodId: { $in: FilterWrapperMarker } },
});
const root = new GroupUIFilterBuilder({
    icon: 'category',
    builderGroups: [
        { builders: [status, period] },
        {
            title: 'Contactgegevens',
            builders: ['Naam', 'E-mailadres', 'Telefoonnummer', 'Adres', 'Opmerkingen'].map((name, index) => new StringFilterBuilder({ key: 'field' + index, name, icon: 'text-style' })),
        },
    ],
});

const registration = new GroupUIFilterBuilder({
    name: 'inschrijving',
    icon: 'links',
    builders: [status, period],
    wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
});
/** The filter of a table with pills, with a relation. */
const pillRoot = new GroupUIFilterBuilder({ icon: 'category', builders: [status, period, registration] });

type Frame = {
    time: number;
    sheetWidth: number;
    sheetHeight: number;
    /** The frozen size the navigation controller of the sheet animates to, null when it is not frozen. */
    target: { width: number; height: number } | null;
    views: { title: string; left: number; opaque: boolean }[];
    /** Whether the view that slides in on a push covers the full height of the controller with an opaque background. */
    enteringCoversController: boolean | null;
};

/** The sheet below a button, or the bottom sheet on a phone. */
function sheetSurface() {
    return document.querySelector<HTMLElement>('.positionable-sheet > div:first-child, .st-bottom-sheet > .surface');
}

function sheetController() {
    return sheetSurface()?.querySelector<HTMLElement>('.navigation-controller') ?? null;
}

function isOpaque(color: string) {
    const alpha = color.match(/^rgba\(.*,\s*([\d.]+)\)$/)?.[1];
    return alpha === undefined || Number(alpha) === 1;
}

function measure(time: number): Frame | null {
    const surface = sheetSurface();
    const controller = sheetController();
    if (!surface || !controller) {
        return null;
    }
    const rect = surface.getBoundingClientRect();
    const entering = controller.querySelector<HTMLElement>(':scope > .push-enter-active > div');
    const frozen = controller.style.height !== '' || controller.style.width !== '';
    return {
        time,
        sheetWidth: rect.width,
        sheetHeight: rect.height,
        target: frozen ? { width: parseFloat(controller.style.width), height: parseFloat(controller.style.height) } : null,
        views: [...surface.querySelectorAll<HTMLElement>('.st-menu')].map(menu => ({
            title: menu.querySelector('.header .title')?.textContent?.trim() ?? '',
            left: menu.getBoundingClientRect().left,
            opaque: isOpaque(getComputedStyle(menu).backgroundColor),
        })),
        enteringCoversController: entering
            ? entering.getBoundingClientRect().bottom >= controller.getBoundingClientRect().bottom - 1 && isOpaque(getComputedStyle(entering).backgroundColor)
            : null,
    };
}

/** Measures the sheet in every animation frame until the returned function is called. */
function recordFrames() {
    const frames: Frame[] = [];
    let request = 0;
    const sample = (time: number) => {
        const frame = measure(time);
        if (frame) {
            frames.push(frame);
        }
        request = requestAnimationFrame(sample);
    };
    request = requestAnimationFrame(sample);
    return () => {
        cancelAnimationFrame(request);
        return frames;
    };
}

/** Waits until the navigation controller of the sheet no longer pins its size, and the sheet keeps its size. */
async function waitUntilSettled() {
    let size = '';
    let stableSince = performance.now();
    await expect.poll(() => {
        const frame = measure(performance.now());
        const next = frame && !frame.target ? `${frame.sheetWidth}x${frame.sheetHeight}` : '';
        if (!next || next !== size) {
            size = next;
            stableSince = performance.now();
            return false;
        }
        return performance.now() - stableSince > 300;
    }, { timeout: 10_000, interval: 16 }).toBe(true);
}

function describeFrames(frames: Frame[]) {
    return frames.map(frame => `${frame.time.toFixed(0)}: ${frame.sheetWidth.toFixed(1)}x${frame.sheetHeight.toFixed(1)}`
        + (frame.target ? ` (to ${frame.target.width}x${frame.target.height})` : '')
        + (frame.enteringCoversController === false ? ' (previous view shows below the new view)' : '')
        + ` [${frame.views.map(view => `${view.title || 'filters'} at ${view.left.toFixed(0)}${view.opaque ? '' : ' transparent'}`).join(', ')}]`).join('\n');
}

/** The values only increase (1) or only decrease (-1), allowing for subpixel rounding. */
function expectMonotonic(values: number[], direction: 1 | -1, description: string) {
    for (let i = 1; i < values.length; i++) {
        expect((values[i] - values[i - 1]) * direction, `frame ${i} of\n${description}`).toBeGreaterThanOrEqual(-0.5);
    }
}

/**
 * While the navigation controller of the sheet pins its size, it animates to the size it gets once it lets go,
 * so the sheet does not jump at the end. The size of the sheet only changes in one direction.
 */
function expectSizeWithoutJump(frames: Frame[]) {
    const description = describeFrames(frames);
    const lastFrozen = frames.findLastIndex(frame => frame.target);
    expect(lastFrozen, `the size was frozen during the animation:\n${description}`).toBeGreaterThanOrEqual(0);
    const controller = sheetController()!;
    expect(frames[lastFrozen].target!.width, description).toBeCloseTo(controller.offsetWidth, 0);
    expect(frames[lastFrozen].target!.height, description).toBeCloseTo(controller.offsetHeight, 0);

    for (const dimension of ['sheetWidth', 'sheetHeight'] as const) {
        const values = frames.map(frame => frame[dimension]);
        expectMonotonic(values, values[values.length - 1] >= values[0] ? 1 : -1, description);
    }
}

/**
 * Both views slide in the same direction, and neither shows through the other: the new view covers the previous
 * one on a push, the previous view uncovers it on a pop.
 */
function expectSlide(frames: Frame[], leaving: string, entering: string, direction: 1 | -1) {
    const description = describeFrames(frames);
    const sliding = frames.filter(frame => frame.views.length === 2);
    expect(sliding.length, `both views are visible while they slide:\n${description}`).toBeGreaterThan(2);
    expect(sliding.every(frame => frame.views.every(view => view.opaque)), description).toBe(true);

    for (const title of [leaving, entering]) {
        const positions = sliding.map(frame => frame.views.find(view => view.title === title)!.left);
        expectMonotonic(positions, direction, description);
    }
    expect(frames.every(frame => frame.enteringCoversController !== false), description).toBe(true);
    expect(frames[frames.length - 1].views.map(view => view.title)).toEqual([entering]);
}

const OpenFilterSheet = defineComponent({
    props: { filter: { type: Object, required: true } },
    setup(props) {
        const { presentPositionableSheet } = usePositionableSheet();
        // Like the filter button of a table
        const open = (event: MouseEvent) => presentPositionableSheet(event, {
            components: [new ComponentWithProperties(NavigationController, { root: AsyncComponent(() => import('./UIFilterSheetRootView.vue'), { filter: props.filter }) })],
        }, { width: filterSheetWidth });
        return () => h('button', { type: 'button', onClick: open }, 'Open');
    },
});

const OpenGroupPopover = defineComponent({
    props: { filter: { type: Object, required: true } },
    setup(props) {
        const { presentGroupPopover } = useEditFilterInGroup();
        // Like a click on a filter group pill
        const open = (event: MouseEvent) => presentGroupPopover(props.filter as GroupUIFilter, 'name', event);
        return () => h('button', { type: 'button', onClick: open }, 'Open');
    },
});

const OpenFromPill = defineComponent({
    props: { filter: { type: Object, required: true }, segment: { type: String, required: true } },
    setup(props) {
        const { editFilterInGroup } = useEditFilterInGroup();
        // Like a click on a part of the pill of the first condition
        const open = (event: MouseEvent) => {
            const group = props.filter as GroupUIFilter;
            return editFilterInGroup(group, group.filters[0], props.segment as FilterPillSegment, event);
        };
        return () => h('button', { type: 'button', onClick: open }, 'Open');
    },
});

/**
 * The sheet opens at its final size: from the first frame in which it shows, it has the size it keeps. It does not show
 * a loading view first and then animate to the size of its view.
 */
function expectOpenAtFinalSize(frames: Frame[]) {
    const description = describeFrames(frames);
    expect(frames.length, description).toBeGreaterThan(2);
    const last = frames[frames.length - 1];
    for (const frame of frames) {
        expect(frame.sheetWidth, description).toBeCloseTo(last.sheetWidth, 0);
        expect(frame.sheetHeight, description).toBeCloseTo(last.sheetHeight, 0);
    }
}

const OpenFilterList = defineComponent({
    props: { filter: { type: Object, required: true } },
    setup(props) {
        const { presentPositionableSheet } = usePositionableSheet();
        // Like the filter button of a table without filter pills
        const open = (event: MouseEvent) => presentPositionableSheet(event, { components: [createPhoneFilterSheet(props.filter as GroupUIFilter)] });
        return () => h('button', { type: 'button', onClick: open }, 'Open');
    },
});

const ConditionList = defineComponent({
    props: { filter: { type: Object, required: true } },
    setup: () => () => h(UIFilterConditionList, { 'builder': root, 'modelValue': null, 'onUpdate:modelValue': () => {} }),
});

/**
 * `insideApp` renders the opener in a modal stack inside the navigation controller of the app, like the web app, instead
 * of in the modal stack of the app itself.
 */
async function renderApp(opener: Component, filter: GroupUIFilter, props: Record<string, unknown> = {}, options: { phone?: boolean; insideApp?: boolean } = {}) {
    // Like chunks the browser already loaded: the views still load asynchronously, but without waiting for the network
    await Promise.all([
        import('./UIFilterSheetRootView.vue'),
        import('./MultipleChoiceUIFilterSheetView.vue'),
        import('./components/UIFilterGroupPopover.vue'),
        import('./UIFilterOperatorSheetView.vue'),
        import('./RelationOperatorSheetView.vue'),
        import('./UIFilterListSheetView.vue'),
    ]);
    const root = new ComponentWithProperties(opener, { filter, ...props });
    await renderInModalStack(options.insideApp ? new ComponentWithProperties(ModalStackComponent, { root }) : root, { animations: true, phone: options.phone });
}

describe('Animations of the compact filter sheet', () => {
    beforeEach(() => {
        // The test runner serializes every logged object, which takes long enough to skip frames
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'info').mockImplementation(() => {});
    });

    test('opens at its final size, and slides to a filter and back without the views showing through each other or the height jumping at the end', { timeout: 60_000 }, async () => {
        await renderApp(OpenFilterSheet, reactive<object>(root.create()) as GroupUIFilter);

        let stop = recordFrames();
        await page.getByRole('button', { name: 'Open' }).click();
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 10_000 }).toBeInTheDocument();
        await waitUntilSettled();
        expectOpenAtFinalSize(stop());

        stop = recordFrames();
        await page.getByRole('option', { name: 'Status' }).click();
        await expect.element(page.getByRole('heading', { name: 'Status' }), { timeout: 10_000 }).toBeVisible();
        await waitUntilSettled();
        let frames = stop();
        expectSlide(frames, '', 'Status', -1);
        expectSizeWithoutJump(frames);

        stop = recordFrames();
        await page.getByRole('button', { name: $t('%Vz') }).click();
        await expect.poll(() => document.querySelectorAll('.positionable-sheet .st-menu').length).toBe(1);
        await waitUntilSettled();
        frames = stop();
        expectSlide(frames, 'Status', '', 1);
        expectSizeWithoutJump(frames);
    });

    test('leaves the size of the navigation controller of the app alone while a view of the sheet loads', { timeout: 60_000 }, async () => {
        const errors = vi.spyOn(console, 'error');
        onTestFinished(() => errors.mockRestore());
        await renderApp(OpenFilterSheet, reactive<object>(root.create()) as GroupUIFilter, {}, { insideApp: true });

        await page.getByRole('button', { name: 'Open' }).click();
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 10_000 }).toBeInTheDocument();
        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        await expect.element(page.getByRole('group', { name: 'Filtergroep' }), { timeout: 10_000 }).toBeVisible();
        await waitUntilSettled();
        // Past the timer that unfreezes a size that stayed frozen, which logs an error
        await new Promise(resolve => setTimeout(resolve, 1_200));

        expect(errors.mock.calls.filter(([message]) => String(message).includes('still frozen'))).toEqual([]);
        // The first navigation controller of the page is the one of the app
        const appController = document.querySelector<HTMLElement>('.modal-stack-component > .navigation-controller');
        expect(appController?.style.height).toBe('');
    });

    test('opens the popover of a filter group at the size of its conditions', { timeout: 60_000 }, async () => {
        const table = reactive<object>(root.fromFilter({ $or: [{ status: { $in: ['nieuw'] } }, { periodId: { $in: ['2025-2026'] } }] })!) as GroupUIFilter;
        await renderApp(OpenGroupPopover, table);

        const stop = recordFrames();
        await page.getByRole('button', { name: 'Open' }).click();
        await expect.element(page.getByTestId('condition-pill').first(), { timeout: 10_000 }).toBeVisible();
        await waitUntilSettled();
        expectOpenAtFinalSize(stop());
    });

    test.each<{ part: string; filter: StamhoofdFilter; segment: FilterPillSegment; content: () => Locator }>([
        { part: 'the operators of a filter', filter: { status: { $in: ['nieuw'] } }, segment: 'operator', content: () => page.getByRole('option').first() },
        { part: 'the value of a filter', filter: { status: { $in: ['nieuw'] } }, segment: 'value', content: () => page.getByRole('heading', { name: 'Status' }) },
        { part: 'the operators of a relation', filter: { registrations: { $elemMatch: { status: { $in: ['nieuw'] } } } }, segment: 'operator', content: () => page.getByRole('option').first() },
    ])('opens $part from its pill at its final size', { timeout: 60_000 }, async ({ filter, segment, content }) => {
        await renderApp(OpenFromPill, reactive<object>(pillRoot.fromFilter(filter)!) as GroupUIFilter, { segment });

        const stop = recordFrames();
        await page.getByRole('button', { name: 'Open' }).click();
        await expect.element(content(), { timeout: 10_000 }).toBeVisible();
        await waitUntilSettled();
        expectOpenAtFinalSize(stop());
    });

    test('opens the active filters in a bottom sheet on a phone at their final size', { timeout: 60_000 }, async () => {
        await renderApp(OpenFilterList, reactive<object>(root.fromFilter({ status: { $in: ['nieuw'] } })!) as GroupUIFilter, {}, { phone: true });

        const stop = recordFrames();
        await page.getByRole('button', { name: 'Open' }).click();
        await expect.element(page.getByRole('group', { name: 'Filters' }), { timeout: 10_000 }).toBeVisible();
        await waitUntilSettled();
        expectOpenAtFinalSize(stop());
    });

    test('opens the filters from + Voorwaarde in a bottom sheet on a phone at their final size', { timeout: 60_000 }, async () => {
        await renderApp(ConditionList, reactive<object>(root.create()) as GroupUIFilter, {}, { phone: true });

        const stop = recordFrames();
        await page.getByRole('button', { name: /Voorwaarde/ }).click();
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 10_000 }).toBeVisible();
        await waitUntilSettled();
        expectOpenAtFinalSize(stop());
    });
});
