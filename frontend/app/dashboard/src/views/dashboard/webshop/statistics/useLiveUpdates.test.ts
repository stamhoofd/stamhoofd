import { expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { nextTick } from 'vue';
import { useLiveUpdates } from './useLiveUpdates';

function renderLiveUpdates(update: () => Promise<void>) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    onTestFinished(() => {
        vi.useRealTimers();
        online.mockRestore();
    });
    let live!: ReturnType<typeof useLiveUpdates>;
    const result = render({
        setup() {
            live = useLiveUpdates(update);
            return () => null;
        },
    });
    return { live, result, online };
}

test('is not live before it starts, and only when what is shown is up to date', () => {
    const { live } = renderLiveUpdates(async () => {});
    expect([live.isStarted.value, live.isLive.value]).toEqual([false, false]);
    live.start(false);
    expect([live.isStarted.value, live.isLive.value]).toEqual([true, false]);
    live.start(true);
    expect(live.isLive.value).toBe(true);
});

test('stops without internet and continues as soon as it is back', async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    const { live, online } = renderLiveUpdates(update);
    live.start(true);
    online.mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    expect(live.isLive.value).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(update).not.toHaveBeenCalled();

    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(update).toHaveBeenCalledOnce();
    expect(live.isLive.value).toBe(true);
});

test('is not live after a failure, and tries again', async () => {
    const update = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(undefined);
    const { live } = renderLiveUpdates(update);
    live.start(true);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(live.isLive.value).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(update).toHaveBeenCalledTimes(2);
    expect(live.isLive.value).toBe(true);
});

test('waits longer after an update that took long', async () => {
    const update = vi.fn(() => new Promise<void>(resolve => setTimeout(resolve, 6000)));
    const { live } = renderLiveUpdates(update);
    live.start(true);
    await vi.advanceTimersByTimeAsync(15_000 + 6000);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(update).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1000);
    expect(update).toHaveBeenCalledTimes(2);
});

test('stops when the page closes', async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    const { live, result } = renderLiveUpdates(update);
    live.start(true);
    await result.unmount();
    live.start(true);
    await nextTick();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(update).not.toHaveBeenCalled();
});
