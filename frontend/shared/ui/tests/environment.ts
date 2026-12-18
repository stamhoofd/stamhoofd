import type { WebEnvironment } from '@stamhoofd/web-environment/WebEnvironment';
import type { App } from 'vue';

let appId = 0;

/** Inline Docs stories and browser tests can mount multiple Vue apps in the same document. */
export function setAppIdPrefix(app: App) {
    app.config.idPrefix = `ui-${++appId}`;
}

export type Platform = 'web' | 'iOS' | 'android';

export type Device = {
    platform: Platform;
    /** A phone rather than a tablet or computer, as AppManager.isPhone detects it in the apps. */
    phone: boolean;
    /** Viewport size in pixels. Defaults to the size of the document. */
    width?: number;
    height?: number;
};

/**
 * The environment that VueGlobalHelper detects in the apps, for a browser on the given device.
 * Used by Storybook and the tests.
 */
export function getWebEnvironment(device: Device = { platform: 'web', phone: false }): WebEnvironment {
    const width = device.width ?? document.documentElement.clientWidth;
    const height = device.height ?? document.documentElement.clientHeight;

    return {
        os: device.platform,
        isNative: false,
        isPhone: device.phone,
        isMobile: width <= 550 || height <= 400,
        isTouch: device.phone,
    };
}

/** The environment that tests/setup.ts installs for every test. */
export const testEnvironment: WebEnvironment = getWebEnvironment();

/** Renders the next components as on this device. tests/setup.ts resets it to a desktop browser after each test. */
export function setTestDevice(device: Device) {
    Object.assign(testEnvironment, getWebEnvironment(device));
}
