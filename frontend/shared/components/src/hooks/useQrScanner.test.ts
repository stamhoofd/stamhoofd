import { expect, test, vi } from 'vitest';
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
