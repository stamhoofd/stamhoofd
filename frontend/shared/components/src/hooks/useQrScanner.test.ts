import { expect, onTestFinished, test, vi } from 'vitest';
import { ref } from 'vue';

import { useQrScanner } from './useQrScanner.ts';

test('Stops a camera that opens after the scanner was stopped', async () => {
    const stream = document.createElement('canvas').captureStream();
    vi.spyOn(stream.getVideoTracks()[0], 'getSettings').mockReturnValue({ deviceId: 'wide' });
    let resolve!: (stream: MediaStream) => void;
    const mainCamera = { kind: 'videoinput', deviceId: 'main', label: 'camera 0, facing back' };
    const getUserMedia = vi.fn(() => new Promise<MediaStream>((r) => {
        resolve = r;
    }));
    vi.spyOn(navigator, 'mediaDevices', 'get').mockReturnValue({ getUserMedia, enumerateDevices: async () => [mainCamera] } as unknown as MediaDevices);

    const scanner = useQrScanner({ video: ref(document.createElement('video')), root: ref(null), onCode: () => {} });
    const started = scanner.start();
    await expect.poll(() => getUserMedia.mock.calls.length).toBe(1);

    scanner.stop();
    resolve(stream);
    await started;

    expect(stream.active).toBe(false);
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(scanner.cameraFailed.value).toBe(false);
});

/**
 * A phone where the camera 'broken' never opens. Delay it to switch again before it fails.
 */
async function startWithBrokenCamera({ delay = Promise.resolve() }: { delay?: Promise<void> } = {}) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const opened: string[] = [];
    const getUserMedia = async ({ video }: { video: { deviceId?: { exact: string } } }) => {
        const deviceId = video.deviceId?.exact ?? 'first';
        if (deviceId === 'broken') {
            await delay;
            throw new Error('Could not start video source');
        }
        opened.push(deviceId);
        const stream = document.createElement('canvas').captureStream();
        vi.spyOn(stream.getVideoTracks()[0], 'getSettings').mockReturnValue({ deviceId });
        return stream;
    };
    const devices = ['first', 'broken', 'last'].map(deviceId => ({ kind: 'videoinput', deviceId, label: deviceId }));
    vi.spyOn(navigator, 'mediaDevices', 'get').mockReturnValue({ getUserMedia, enumerateDevices: async () => devices } as unknown as MediaDevices);

    const scanner = useQrScanner({ video: ref(document.createElement('video')), root: ref(null), onCode: () => {} });
    onTestFinished(() => {
        scanner.stop();
        vi.restoreAllMocks();
    });
    await scanner.start();
    return { scanner, opened };
}

test('Tells when a camera does not open, until switching to one that does', async () => {
    const { scanner, opened } = await startWithBrokenCamera();

    scanner.switchCamera();
    await expect.poll(() => scanner.switchFailed.value).toBe(true);

    scanner.switchCamera();
    await expect.poll(() => opened).toEqual(['first', 'last']);
    expect(scanner.switchFailed.value).toBe(false);
});

test('Keeps scanning when the cameras can not be listed', async () => {
    const { scanner } = await startWithBrokenCamera();
    vi.spyOn(navigator.mediaDevices, 'enumerateDevices').mockRejectedValue(new Error('Not allowed'));

    await scanner.start();

    expect(scanner.cameraFailed.value).toBe(false);
});

test('Ignores a camera that does not open after switching to the next one', async () => {
    let fail!: () => void;
    const { scanner, opened } = await startWithBrokenCamera({ delay: new Promise<void>((resolve) => {
        fail = resolve;
    }) });

    scanner.switchCamera();
    scanner.switchCamera();
    await expect.poll(() => opened).toEqual(['first', 'last']);
    fail();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(scanner.switchFailed.value).toBe(false);
});
