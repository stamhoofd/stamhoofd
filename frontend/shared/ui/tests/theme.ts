import { expect, onTestFinished } from 'vitest';
import { cdp } from 'vitest/browser';

/** Every way to get dark or light colors: the setting of the system, and the theme class on the body that wins from it. */
export const themes = [
    { name: 'dark system setting', system: 'dark', bodyClass: '', dark: true },
    { name: 'dark theme class', system: 'light', bodyClass: 'dark', dark: true },
    { name: 'light system setting', system: 'light', bodyClass: '', dark: false },
    { name: 'light theme class', system: 'dark', bodyClass: 'light', dark: false },
] as const;

/** Uses the theme until the end of the test. The test has to load `@stamhoofd/scss/base/dark-modus.scss` for the colors. */
export async function useTheme(theme: typeof themes[number]) {
    const original = document.body.className;
    onTestFinished(async () => {
        document.body.className = original;
        await cdp().send('Emulation.setEmulatedMedia', { features: [] });
    });
    document.body.className = theme.bodyClass;
    await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme.system }] });
}

/**
 * Renders with this number of screen pixels per CSS pixel until the end of the test. Call it before useTheme with a dark
 * system setting: Chromium only applies the media queries of the new ratio once another media feature changes.
 */
export async function usePixelRatio(deviceScaleFactor: number) {
    onTestFinished(async () => {
        await cdp().send('Emulation.clearDeviceMetricsOverride');
    });
    // A width and height of 0 keep the size of the window
    await cdp().send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor, mobile: false });
    await expect.poll(() => window.devicePixelRatio).toBe(deviceScaleFactor);
}

/** A color of the theme inside the element, as [red, green, blue]. */
export function getThemeColor(name: string, parent: HTMLElement = document.body) {
    const probe = document.createElement('div');
    // Without a value for the property, as in light mode, components use a fixed color
    probe.style.background = `var(${name}, transparent)`;
    parent.append(probe);
    const { backgroundColor } = getComputedStyle(probe);
    probe.remove();
    return backgroundColor.match(/[\d.]+/g)!.slice(0, 3).map(Number);
}
