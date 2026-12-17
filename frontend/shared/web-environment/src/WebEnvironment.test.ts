import { describe, expect, test } from 'vitest';
import { createApp, defineComponent, h } from 'vue';
import type { WebEnvironment } from './WebEnvironment.ts';
import { installWebEnvironment, isSmallViewport, useIsAndroid, useIsIOS, useIsMobile, useIsPhone, useOS } from './WebEnvironment.ts';

function readHooks(setupApp: (app: ReturnType<typeof createApp>) => void) {
    let result: Record<string, unknown> = {};
    const app = createApp(defineComponent({
        setup() {
            result = { os: useOS(), isAndroid: useIsAndroid(), isIOS: useIsIOS(), isPhone: useIsPhone(), isMobile: useIsMobile() };
            return () => h('div');
        },
    }));
    setupApp(app);
    app.mount(document.createElement('div'));
    app.unmount();
    return { result, globalProperties: app.config.globalProperties };
}

const iPhone: WebEnvironment = { os: 'iOS', isNative: true, isPhone: true, isMobile: true, isTouch: true };

describe('WebEnvironment', () => {
    test('hooks return the installed environment', () => {
        const { result } = readHooks(app => installWebEnvironment(app, iPhone));
        expect(result).toEqual({ os: 'iOS', isAndroid: false, isIOS: true, isPhone: true, isMobile: true });
    });

    test('installs the global properties that older components use', () => {
        const { globalProperties } = readHooks(app => installWebEnvironment(app, { ...iPhone, os: 'android' }));
        expect(globalProperties).toMatchObject({ $OS: 'android', $isAndroid: true, $isIOS: false, $isNative: true, $isPhone: true, $isMobile: true, $isTouch: true });
    });

    test('keeps the global properties in sync with the installed environment', () => {
        const environment = { ...iPhone };
        const { globalProperties } = readHooks(app => installWebEnvironment(app, environment));
        environment.os = 'android';
        expect(globalProperties.$isAndroid).toBe(true);
        expect(globalProperties.$OS).toBe('android');
    });

    test('falls back to the platform flags when only those are set', () => {
        const { result } = readHooks((app) => {
            app.config.globalProperties.$isIOS = true;
        });
        expect(result).toMatchObject({ os: 'iOS', isIOS: true });
    });

    test('uses the small layout up to 550px wide or 400px high', () => {
        expect(isSmallViewport(550, 800)).toBe(true);
        expect(isSmallViewport(800, 400)).toBe(true);
        expect(isSmallViewport(551, 401)).toBe(false);
    });

    test('falls back to global properties set without installWebEnvironment', () => {
        const { result } = readHooks((app) => {
            app.config.globalProperties.$OS = 'android';
            app.config.globalProperties.$isPhone = true;
        });
        expect(result).toEqual({ os: 'android', isAndroid: true, isIOS: false, isPhone: true, isMobile: false });
    });
});
