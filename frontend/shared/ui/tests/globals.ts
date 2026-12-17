import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import type { ComponentCustomProperties } from 'vue';

export type Platform = 'web' | 'iOS' | 'android';

/**
 * Installs the global properties from ui.d.ts, as VueGlobalHelper does in the apps.
 * Used by Storybook and the tests.
 */
export function installGlobals(properties: Partial<ComponentCustomProperties>, platform: Platform = 'web') {
    properties.STAMHOOFD = STAMHOOFD;
    properties.$t = (...args) => I18nController.getI18n().$t(...args);
    properties.$OS = platform;
    properties.$isAndroid = platform === 'android';
    properties.$isIOS = platform === 'iOS';
    properties.$isPhone = platform !== 'web';
    properties.$isMobile = platform !== 'web' || document.documentElement.clientWidth <= 550;

    document.body.classList.remove('web-web', 'web-iOS', 'web-android');
    document.body.classList.add('web-' + platform);
}
