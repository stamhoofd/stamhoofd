/**
 * Without a resolution, browsers use 640x480: QR codes at a distance are then only a few pixels wide.
 */
function getCameraConstraints(deviceId: string | null): MediaStreamConstraints {
    return {
        video: {
            // Without exact, the browser may open a different camera that comes closer to the resolution
            ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' }),
            width: { ideal: 1920 },
            height: { ideal: 1080 },
        },
        audio: false,
    };
}

/**
 * The main back camera of an Android phone, or null when the browser does not tell (e.g. on iOS, or without camera permission).
 *
 * Chromium lists the back cameras of Android in reverse, and `facingMode: 'environment'` opens the first one that fits.
 * On phones with multiple lenses, that is often the ultra wide or telephoto lens. According to the Android compatibility
 * requirements, the main back camera is the one with the lowest number. Only the label contains it: 'camera 0, facing back',
 * or 'camera2 0, facing back' in older versions.
 */
export function findMainBackCamera<T extends Pick<MediaDeviceInfo, 'label'>>(cameras: T[]): T | null {
    let main: { camera: T; number: number } | null = null;

    for (const camera of cameras) {
        const match = camera.label.match(/(\d+), facing back/i);
        if (!match || camera.label.includes('infrared')) {
            continue;
        }
        const number = parseInt(match[1]);
        if (main === null || number < main.number) {
            main = { camera, number };
        }
    }

    return main?.camera ?? null;
}

/**
 * Opens this camera, or the main back camera when no camera is chosen yet or the chosen camera is disconnected.
 *
 * This can take multiple attempts. When isCancelled returns true, no other camera is opened anymore. A stream can still be
 * returned: stop it yourself.
 */
export async function openCamera(deviceId: string | null, { isCancelled = () => false }: { isCancelled?: () => boolean } = {}): Promise<MediaStream> {
    if (deviceId) {
        try {
            return await navigator.mediaDevices.getUserMedia(getCameraConstraints(deviceId));
        } catch (e) {
            // Browsers use this error when there is no camera with this id
            if (isCancelled() || (e as Error).name !== 'OverconstrainedError') {
                throw e;
            }
            console.error(e);
        }
    }

    const stream = await navigator.mediaDevices.getUserMedia(getCameraConstraints(null));

    // The labels are only known once we have permission
    const devices = await navigator.mediaDevices.enumerateDevices().catch((e) => {
        console.error(e);
        return [];
    });
    const mainCamera = findMainBackCamera(devices);
    const openedDeviceId = stream.getVideoTracks()[0]?.getSettings().deviceId;
    if (isCancelled() || !mainCamera || !openedDeviceId || mainCamera.deviceId === openedDeviceId) {
        return stream;
    }

    // Most phones can only open one camera at a time
    stopCamera(stream);
    try {
        return await navigator.mediaDevices.getUserMedia(getCameraConstraints(mainCamera.deviceId));
    } catch (e) {
        if (isCancelled()) {
            throw e;
        }
        console.error(e);
        return await navigator.mediaDevices.getUserMedia(getCameraConstraints(openedDeviceId));
    }
}

export function stopCamera(stream: MediaStream) {
    for (const track of stream.getTracks()) {
        track.stop();
    }
}
