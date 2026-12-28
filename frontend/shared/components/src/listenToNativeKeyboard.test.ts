import { afterEach, expect, test, vi } from 'vitest';
import type { KeyboardPlugin } from './listenToNativeKeyboard.ts';
import { listenToNativeKeyboard } from './listenToNativeKeyboard.ts';

afterEach(() => {
    vi.restoreAllMocks();
});

function mockWebView() {
    const viewport = Object.assign(new EventTarget(), { height: window.innerHeight });
    vi.spyOn(window, 'visualViewport', 'get').mockReturnValue(viewport as unknown as VisualViewport);
    return {
        setKeyboardHeight(height: number) {
            viewport.height = window.innerHeight - height;
            viewport.dispatchEvent(new Event('resize'));
        },
    };
}

function mockPlugin() {
    const listeners = new Map<string, (info: { keyboardHeight: number }) => void>();
    const plugin: KeyboardPlugin = {
        addListener: (event: string, listener: (info: { keyboardHeight: number }) => void) => {
            listeners.set(event, listener);
            return Promise.resolve();
        },
    };
    return { plugin, report: (event: string, keyboardHeight = 0) => listeners.get(event)?.({ keyboardHeight }) };
}

test('notices a keyboard on Android that closed without the plugin reporting it', () => {
    const webView = mockWebView();
    const { plugin, report } = mockPlugin();
    const setHeight = vi.fn();
    listenToNativeKeyboard(plugin, 'android', setHeight);

    webView.setKeyboardHeight(336);
    report('keyboardWillShow', 336);
    expect(setHeight).toHaveBeenLastCalledWith(336);

    // The app was in the background: no keyboardWillHide
    webView.setKeyboardHeight(0);
    expect(setHeight).toHaveBeenLastCalledWith(0);
});

test('ignores a wrong height of the plugin when the visual viewport shrinks', () => {
    const webView = mockWebView();
    const { plugin, report } = mockPlugin();
    const setHeight = vi.fn();
    listenToNativeKeyboard(plugin, 'android', setHeight);

    webView.setKeyboardHeight(336);
    // Android can report only the toolbar of the keyboard after a switch between apps
    report('keyboardWillShow', 48);
    expect(setHeight).toHaveBeenLastCalledWith(336);
});

test('notices a keyboard on Android that is already open', () => {
    const webView = mockWebView();
    webView.setKeyboardHeight(336);
    const setHeight = vi.fn();
    listenToNativeKeyboard(mockPlugin().plugin, 'android', setHeight);
    expect(setHeight).toHaveBeenLastCalledWith(336);
});

test.each(['android', 'ios'] as const)('follows the plugin on %s when the visual viewport does not shrink', (platform) => {
    mockWebView();
    const { plugin, report } = mockPlugin();
    const setHeight = vi.fn();
    listenToNativeKeyboard(plugin, platform, setHeight);

    report('keyboardWillShow', 300);
    expect(setHeight).toHaveBeenLastCalledWith(300);
    report('keyboardWillHide');
    expect(setHeight).toHaveBeenLastCalledWith(0);
});

test('notices a missed close on older web views when the app comes back without a focused field', () => {
    mockWebView();
    const { plugin, report } = mockPlugin();
    const setHeight = vi.fn();
    listenToNativeKeyboard(plugin, 'android', setHeight);
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    report('keyboardWillShow', 336);

    // Android opens the keyboard again for a field that kept its focus
    document.dispatchEvent(new Event('visibilitychange'));
    expect(setHeight).toHaveBeenLastCalledWith(336);

    // The view of the field closed in the background: no keyboardWillHide
    field.remove();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(setHeight).toHaveBeenLastCalledWith(0);
});
