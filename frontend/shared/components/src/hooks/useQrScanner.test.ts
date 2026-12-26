import { expect, test, vi } from 'vitest';
import { ref } from 'vue';

import { useQrScanner } from './useQrScanner.ts';

test('Stops a camera that opens after the scanner was stopped', async () => {
    const stream = document.createElement('canvas').captureStream();
    let resolve!: (stream: MediaStream) => void;
    const getUserMedia = vi.fn(() => new Promise<MediaStream>((r) => {
        resolve = r;
    }));
    vi.spyOn(navigator, 'mediaDevices', 'get').mockReturnValue({ getUserMedia, enumerateDevices: async () => [] } as unknown as MediaDevices);

    const scanner = useQrScanner({ video: ref(document.createElement('video')), root: ref(null), onCode: () => {} });
    const started = scanner.start();
    await expect.poll(() => getUserMedia.mock.calls.length).toBe(1);

    scanner.stop();
    resolve(stream);
    await started;

    expect(stream.active).toBe(false);
    expect(scanner.cameraFailed.value).toBe(false);
});
