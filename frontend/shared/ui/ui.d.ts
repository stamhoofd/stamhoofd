export {};

/**
 * Global properties the host application installs (see VueGlobalHelper in @stamhoofd/components).
 * Components in this package may only rely on the properties listed here.
 */
declare module 'vue' {
    interface ComponentCustomProperties {
        $OS: 'android' | 'iOS' | 'web' | 'macOS' | 'windows' | 'unknown';
        $isAndroid: boolean;
        $isIOS: boolean;
        $isMobile: boolean;
        /** Phone (not a tablet), based on the device, regardless of the window size */
        $isPhone: boolean;
        $t: (key: string, replace?: Record<string, string | { toString(): string }>) => string;
        STAMHOOFD: FrontendEnvironment;
    }
}

type FrontendEnvironment = import('@stamhoofd/types/Environment').FrontendEnvironment;
