import type { App, InjectionKey } from 'vue';
import { getCurrentInstance, inject } from 'vue';

export type OperatingSystem = 'android' | 'iOS' | 'web' | 'macOS' | 'windows' | 'unknown';

/** The device and platform the app runs on. Detected once when the app starts. */
export type WebEnvironment = {
    os: OperatingSystem;
    /** Runs in the native iOS or Android app. */
    isNative: boolean;
    /** A phone rather than a tablet or computer, based on the device and not on the window size. */
    isPhone: boolean;
    /** A small window: up to 550px wide or 400px high. */
    isMobile: boolean;
    isTouch: boolean;
};

const WebEnvironmentKey: InjectionKey<WebEnvironment> = Symbol('WebEnvironment');

type LegacyGlobals = {
    $OS: OperatingSystem;
    $isNative: boolean;
    $isPhone: boolean;
    $isMobile: boolean;
    $isTouch: boolean;
    $isAndroid: boolean;
    $isIOS: boolean;
    $isMac: boolean;
};

/** Whether a window of this size gets the small (mobile) layout. */
export function isSmallViewport(width: number, height: number): boolean {
    return width <= 550 || height <= 400;
}

/**
 * Provides the environment to the hooks below. Also defines the global properties ($OS, $isAndroid...) that older
 * components still use in their templates. They read the same object, so they stay in sync when it changes.
 */
export function installWebEnvironment(app: App, environment: WebEnvironment) {
    app.provide(WebEnvironmentKey, environment);

    const globals: { [K in keyof LegacyGlobals]: () => LegacyGlobals[K] } = {
        $OS: () => environment.os,
        $isNative: () => environment.isNative,
        $isPhone: () => environment.isPhone,
        $isMobile: () => environment.isMobile,
        $isTouch: () => environment.isTouch,
        $isAndroid: () => environment.os === 'android',
        $isIOS: () => environment.os === 'iOS',
        $isMac: () => environment.os === 'macOS',
    };
    for (const [name, get] of Object.entries(globals)) {
        Object.defineProperty(app.config.globalProperties, name, { get, enumerable: true, configurable: true });
    }
}

/**
 * Falls back to the global properties for apps and tests that set them without installWebEnvironment.
 * @todo Remove once every app and test installs the environment.
 */
function getLegacyEnvironment(): WebEnvironment {
    const properties = (getCurrentInstance()?.appContext.config.globalProperties ?? {}) as Partial<LegacyGlobals>;
    return {
        os: properties.$OS ?? (properties.$isAndroid ? 'android' : (properties.$isIOS ? 'iOS' : 'web')),
        isNative: properties.$isNative ?? false,
        isPhone: properties.$isPhone ?? false,
        isMobile: properties.$isMobile ?? false,
        isTouch: properties.$isTouch ?? false,
    };
}

export function useWebEnvironment(): WebEnvironment {
    return inject(WebEnvironmentKey, null) ?? getLegacyEnvironment();
}

export function useOS(): OperatingSystem {
    return useWebEnvironment().os;
}

export function useIsAndroid(): boolean {
    return useOS() === 'android';
}

export function useIsIOS(): boolean {
    return useOS() === 'iOS';
}

export function useIsMac(): boolean {
    return useOS() === 'macOS';
}

export function useIsPhone(): boolean {
    return useWebEnvironment().isPhone;
}

export function useIsMobile(): boolean {
    return useWebEnvironment().isMobile;
}
