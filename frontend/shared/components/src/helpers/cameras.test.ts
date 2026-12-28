import { afterEach, describe, expect, test, vi } from 'vitest';

import { findMainBackCamera, openCamera } from './cameras.ts';

function findLabel(labels: string[]) {
    return findMainBackCamera(labels.map(label => ({ label })))?.label ?? null;
}

describe('findMainBackCamera', () => {
    test('Picks the back camera with the lowest number, regardless of the order', () => {
        expect(findLabel(['camera2 1, facing front', 'camera2 3, facing back', 'camera2 2, facing back', 'camera2 0, facing back'])).toBe('camera2 0, facing back');
        expect(findLabel(['camera 1, facing front', 'camera 10, facing back', 'camera 2, facing back'])).toBe('camera 2, facing back');
    });

    test('Ignores infrared cameras', () => {
        expect(findLabel(['camera 0, facing back, infrared', 'camera 2, facing back'])).toBe('camera 2, facing back');
    });

    test('Returns null when the labels do not contain the number of a back camera', () => {
        expect(findLabel([])).toBeNull();
        expect(findLabel(['', ''])).toBeNull();
        expect(findLabel(['camera2 1, facing front'])).toBeNull();
        expect(findLabel(['Front Camera', 'Back Ultra Wide Camera', 'Back Camera'])).toBeNull();
    });
});

describe('openCamera', () => {
    const wideCamera = { kind: 'videoinput', deviceId: 'wide', label: 'camera 2, facing back' };
    const mainCamera = { kind: 'videoinput', deviceId: 'main', label: 'camera 0, facing back' };

    afterEach(() => {
        vi.restoreAllMocks();
    });

    /**
     * A phone that opens the wide camera by default
     */
    function mockPhone({ unavailable, disconnected }: { unavailable?: string; disconnected?: string } = {}) {
        const live: string[] = [];
        const getUserMedia = vi.fn(async (constraints: { video: { deviceId?: { exact: string } } }) => {
            const deviceId = constraints.video.deviceId?.exact ?? 'wide';
            if (deviceId === disconnected) {
                throw Object.assign(new Error('Invalid constraint'), { name: 'OverconstrainedError' });
            }
            if (deviceId === unavailable) {
                throw new Error('Could not start video source');
            }
            live.push(deviceId);
            const track = { getSettings: () => ({ deviceId }), stop: () => live.splice(live.indexOf(deviceId), 1) };
            return { getTracks: () => [track], getVideoTracks: () => [track] };
        });
        vi.spyOn(navigator, 'mediaDevices', 'get').mockReturnValue({ getUserMedia, enumerateDevices: async () => [wideCamera, mainCamera] } as unknown as MediaDevices);
        return { live, getUserMedia };
    }

    test('Opens the main camera when the browser opens a different one', async () => {
        const { live } = mockPhone();
        await openCamera(null, () => false);
        expect(live).toEqual(['main']);
    });

    test('Opens the chosen camera', async () => {
        const { live, getUserMedia } = mockPhone();
        await openCamera('wide', () => false);
        expect(live).toEqual(['wide']);
        expect(getUserMedia).toHaveBeenCalledOnce();
    });

    test('Keeps the camera of the browser when the main camera does not open', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { live } = mockPhone({ unavailable: 'main' });
        await openCamera(null, () => false);
        expect(live).toEqual(['wide']);
    });

    test('Opens the main camera when the chosen camera is disconnected', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { live } = mockPhone({ disconnected: 'usb' });
        await openCamera('usb', () => false);
        expect(live).toEqual(['main']);
    });

    test('Does not open a different camera when the chosen camera fails for another reason', async () => {
        const { live } = mockPhone({ unavailable: 'wide' });
        await expect(openCamera('wide', () => false)).rejects.toThrow('Could not start video source');
        expect(live).toEqual([]);
    });

    test('Does not open the main camera anymore when cancelled', async () => {
        const { live, getUserMedia } = mockPhone();
        expect(await openCamera(null, () => true)).toBeNull();
        expect(live).toEqual([]);
        expect(getUserMedia).toHaveBeenCalledOnce();
    });

    test('Does not open a different camera anymore when cancelled while the chosen camera fails', async () => {
        const { live, getUserMedia } = mockPhone({ disconnected: 'usb' });
        vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(await openCamera('usb', () => true)).toBeNull();
        expect(live).toEqual([]);
        expect(getUserMedia).toHaveBeenCalledOnce();
    });

    test('Does not reopen the camera of the browser when cancelled while the main camera fails', async () => {
        const { live, getUserMedia } = mockPhone({ unavailable: 'main' });
        vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(await openCamera(null, () => getUserMedia.mock.calls.length > 1)).toBeNull();
        expect(live).toEqual([]);
    });

    test('Keeps the camera of the browser when the cameras can not be listed', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { live } = mockPhone();
        vi.spyOn(navigator.mediaDevices, 'enumerateDevices').mockRejectedValue(new Error('Not allowed'));
        await openCamera(null, () => false);
        expect(live).toEqual(['wide']);
    });
});
