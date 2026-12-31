import { ReservedSeat, SeatingMasterplan, SeatingMasterplanElement, SeatingMasterplanElementType, SeatingMasterplanZone, SeatingPlan, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection } from '@stamhoofd/structures';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';

import SeatingMasterplanBox from './SeatingMasterplanBox.vue';

const section = SeatingPlanSection.create({
    rows: [SeatingPlanRow.create({ label: 'A', seats: ['1', '2', '3'].map(label => SeatingPlanSeat.create({ label })) })],
});
const seatingPlan = SeatingPlan.create({ sections: [section] });
const stage = SeatingMasterplanElement.create({ y: -120, width: 150, height: 40 });
const lights = SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.ShowLights, y: -60, width: 300, height: 200 });
const createMasterplan = (...elements: SeatingMasterplanElement[]) => SeatingMasterplan.create({ zones: [SeatingMasterplanZone.create({ sectionId: section.id, width: 150, height: 60 })], elements });

let frames = 0;

beforeEach(() => {
    const requestFrame = window.requestAnimationFrame.bind(window);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        frames++;
        return requestFrame(callback);
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

function renderBox(masterplan: SeatingMasterplan, props: { seats?: ReservedSeat[]; setSeats?: () => void } = { setSeats: () => {} }) {
    const { container, rerender } = render(SeatingMasterplanBox, {
        props: { seatingPlan, masterplan, ...props },
        global: {
            config: { globalProperties: { $t: (globalThis as any).$t ?? ((value: string) => value), $isMobile: false } as any },
            directives: { tooltip: {} },
        },
    });
    return { container, rerender, getLights: () => container.querySelector<HTMLCanvasElement>('[data-testid="show-lights"]') };
}

/** The plan is only drawn again when something moves */
async function countFrames() {
    frames = 0;
    await new Promise(resolve => setTimeout(resolve, 300));
    return frames;
}

const isDrawn = (canvas: HTMLCanvasElement) => canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some(value => value > 0);

test('show lights move behind the canvas with the seats, which still gets the clicks', async () => {
    const { container, getLights } = renderBox(createMasterplan(stage, lights));
    const canvas = getLights()!;
    await expect.poll(() => isDrawn(canvas)).toBe(true);
    const before = canvas.toDataURL();
    await expect.poll(() => canvas.toDataURL()).not.toBe(before);
    expect(await countFrames()).toBeGreaterThan(0);

    const { left, top, width, height } = canvas.getBoundingClientRect();
    const canvases = container.querySelectorAll('canvas');
    expect(canvases).toHaveLength(3);
    expect(document.elementFromPoint(left + width / 2, top + height / 2)).toBe(canvases[2]);
});

test('a plan without show lights has one canvas and is not drawn all the time', async () => {
    const { container } = renderBox(createMasterplan(stage));
    await expect.poll(() => isDrawn(container.querySelector('canvas')!)).toBe(true);
    expect(container.querySelectorAll('canvas')).toHaveLength(1);
    await expect.poll(countFrames, { timeout: 10_000 }).toBe(0);
});

test('nothing moves anymore after the show lights are removed', async () => {
    const { container, getLights, rerender } = renderBox(createMasterplan(stage, lights));
    await expect.poll(() => isDrawn(getLights()!)).toBe(true);
    await expect.poll(countFrames).toBeGreaterThan(0);
    await rerender({ masterplan: createMasterplan(stage) });
    expect(container.querySelectorAll('canvas')).toHaveLength(1);
    await expect.poll(countFrames, { timeout: 10_000 }).toBe(0);
});

test('show lights stand still for people who prefer less movement', async () => {
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation(query => matchMedia(query.includes('prefers-reduced-motion') ? 'all' : query));
    const { getLights } = renderBox(createMasterplan(stage, lights));
    await expect.poll(() => isDrawn(getLights()!)).toBe(true);
    await expect.poll(countFrames, { timeout: 10_000 }).toBe(0);
});

test('show lights stand still on a ticket', async () => {
    const { getLights } = renderBox(createMasterplan(stage, lights), { seats: [ReservedSeat.create({ section: section.id, row: 'A', seat: '2' })] });
    await expect.poll(() => isDrawn(getLights()!)).toBe(true);
    // First the plan moves to the seat
    await expect.poll(countFrames, { timeout: 15_000 }).toBe(0);
});

test('show lights stand still while they are not on the screen', async () => {
    const { container, getLights } = renderBox(createMasterplan(stage, lights));
    await expect.poll(() => isDrawn(getLights()!)).toBe(true);
    await expect.poll(countFrames).toBeGreaterThan(0);
    container.style.transform = 'translateX(-5000px)';
    await expect.poll(countFrames, { timeout: 10_000 }).toBe(0);
    container.style.transform = '';
    await expect.poll(countFrames, { timeout: 10_000 }).toBeGreaterThan(0);
});

test('show lights stand still while the plan shows another place', async () => {
    const far = SeatingMasterplanElement.create({ ...lights, y: -5000 });
    const { container } = renderBox(createMasterplan(stage, far));
    await expect.poll(() => isDrawn(container.querySelectorAll('canvas')[2])).toBe(true);
    await expect.poll(countFrames, { timeout: 10_000 }).toBe(0);
});
