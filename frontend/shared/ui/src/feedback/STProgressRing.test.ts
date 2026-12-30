import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STProgressRing from './STProgressRing.vue';

const props: InstanceType<typeof STProgressRing>['$props'] = { radius: 8, stroke: 3 };
// The line runs in the middle of the stroke: a circle with a radius of 5 px
const circumference = 5 * 2 * Math.PI;

afterEach(() => {
    vi.useRealTimers();
});

test.each([
    [undefined, 1],
    [0, 1],
    [0.25, 0.75],
    [1, 0],
])('progress %s leaves %s of the ring empty', (progress, empty) => {
    const { container } = render(STProgressRing, { props: { ...props, progress } });
    const svg = container.querySelector('svg')!;
    const bar = svg.querySelector<SVGCircleElement>('.bar')!;

    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.hasAttribute('data-loading')).toBe(false);
    expect(parseFloat(bar.style.strokeDashoffset)).toBeCloseTo(empty * circumference, 2);
});

test('the border is transparent space around the ring', () => {
    const { container } = render(STProgressRing, { props: { ...props, borderWidth: 2 } });
    const svg = container.querySelector('svg')!;

    expect(svg.getBoundingClientRect().width).toBe(20);
    expect(getComputedStyle(svg).borderColor).toBe('rgba(0, 0, 0, 0)');
});

test('continues to the progress once it has loaded', async () => {
    const screen = render(STProgressRing, { props: { ...props, loading: true } });
    const svg = screen.container.querySelector('svg')!;
    const bar = svg.querySelector<SVGCircleElement>('.bar')!;
    expect(svg.hasAttribute('data-loading')).toBe(true);
    expect(getComputedStyle(svg).animationName).not.toBe('none');

    await screen.rerender({ loading: false, progress: 0.5 });

    await expect.poll(() => svg.hasAttribute('data-loading')).toBe(false);
    await expect.poll(() => parseFloat(bar.style.strokeDashoffset)).toBeCloseTo(circumference / 2, 2);
    expect(svg.style.animation).toBe('');
});

test('starts to spin when loading starts later', async () => {
    const screen = render(STProgressRing, { props: { ...props, progress: 0.5 } });
    const svg = screen.container.querySelector('svg')!;

    await screen.rerender({ loading: true });

    await expect.poll(() => getComputedStyle(svg).animationName).not.toBe('none');
    expect(svg.hasAttribute('data-loading')).toBe(true);
});

test('stops spinning when loading ends while the animation is still starting', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const screen = render(STProgressRing, { props: { ...props, progress: 0.5 } });
    const svg = screen.container.querySelector('svg')!;

    await screen.rerender({ loading: true });
    expect(svg.hasAttribute('data-loading')).toBe(true);
    await screen.rerender({ loading: false });
    await vi.advanceTimersByTimeAsync(1000);

    expect(svg.hasAttribute('data-loading')).toBe(false);
});

test('keeps spinning when loading starts again right after it ended', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const screen = render(STProgressRing, { props: { ...props, loading: true } });
    const svg = screen.container.querySelector('svg')!;

    await screen.rerender({ loading: false });
    await screen.rerender({ loading: true });
    await vi.advanceTimersByTimeAsync(1000);

    expect(svg.hasAttribute('data-loading')).toBe(true);
    expect(getComputedStyle(svg).animationName).not.toBe('none');
});

test('stays in place when the opacity changes at the moment loading ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const screen = render(STProgressRing, { props: { ...props, loading: true } });
    const svg = screen.container.querySelector('svg')!;

    await screen.rerender({ loading: false, progress: 1, opacity: 0 });

    // Frozen where the animation was, until the ring continues to the progress
    expect(svg.style.animationName).toBe('none');
    expect(svg.style.transform).not.toBe('');
    await vi.advanceTimersByTimeAsync(1000);
    expect(svg.style.transform).toBe('');
    expect(svg.style.opacity).toBe('0');
});

test('an exact ring counts its round ends as part of the progress', async () => {
    const screen = render(STProgressRing, { props: { ...props, progress: 0.5, exact: true } });
    const bar = screen.container.querySelector<SVGCircleElement>('.bar')!;
    const getLength = () => circumference - parseFloat(bar.style.strokeDashoffset);
    // Each round end adds half of the stroke of 3 px
    expect(getLength() + 3).toBeCloseTo(circumference / 2, 2);

    await screen.rerender({ progress: 1 });
    expect(getLength()).toBeCloseTo(circumference, 2);

    await screen.rerender({ progress: 0 });
    expect(getComputedStyle(bar).visibility).toBe('hidden');
});

test('shows the color and the track', () => {
    const getStrokes = (options: Partial<typeof props>) => [...render(STProgressRing, { props: { ...props, progress: 0.5, ...options } }).container.querySelectorAll('circle')].map(circle => getComputedStyle(circle).stroke);
    const [track, bar] = getStrokes({});
    const [noTrack, warning] = getStrokes({ track: 'none', color: 'warning' });
    expect(warning).not.toBe(bar);
    expect(noTrack).toBe('rgba(0, 0, 0, 0)');
    expect(track).not.toBe(noTrack);
});
