import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import type { ComponentCustomProperties } from 'vue';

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
 * Installs the global properties from ui.d.ts, as VueGlobalHelper does in the apps.
 * Used by Storybook and the tests.
 */
export function installGlobals(properties: Partial<ComponentCustomProperties>, device: Device = { platform: 'web', phone: false }) {
    const width = device.width ?? document.documentElement.clientWidth;
    const height = device.height ?? document.documentElement.clientHeight;

    properties.STAMHOOFD = STAMHOOFD;
    properties.$t = (...args) => I18nController.getI18n().$t(...args);
    properties.$OS = device.platform;
    properties.$isAndroid = device.platform === 'android';
    properties.$isIOS = device.platform === 'iOS';
    properties.$isPhone = device.phone;
    properties.$isMobile = width <= 550 || height <= 400;

    document.body.classList.remove('web-web', 'web-iOS', 'web-android');
    document.body.classList.add('web-' + device.platform);
}
