/** The part of the Keyboard plugin of Capacitor that reports when the keyboard opens and closes. */
export type KeyboardPlugin = {
    addListener(event: 'keyboardWillShow', listener: (info: { keyboardHeight: number }) => void): Promise<unknown>;
    addListener(event: 'keyboardWillHide', listener: () => void): Promise<unknown>;
};

/** An iframe can have a focused field that is not visible from here. */
const textFields = 'input, textarea, iframe, [contenteditable]:not([contenteditable=false])';

/**
 * Calls `setHeight` with the height of the keyboard in the native apps, 0 when it closes.
 *
 * On Android, the plugin only reports a keyboard that closes with an animation. When it closes while the app is in the
 * background, nothing is reported and the app would keep room for it. Newer web views (WebView 139 on Android 11) also
 * shrink the visual viewport by the keyboard, and that is always up to date. So from the first time that happens, only
 * the visual viewport counts. Older web views only have the plugin, so there the height is reset when the app comes back
 * without a focused field.
 */
export function listenToNativeKeyboard(plugin: KeyboardPlugin, platform: 'ios' | 'android', setHeight: (height: number) => void) {
    const visualViewport = platform === 'android' ? window.visualViewport : null;
    let followsViewport = false;

    const onViewportChange = () => {
        const height = visualViewport ? Math.max(0, Math.round(window.innerHeight - visualViewport.height)) : 0;
        followsViewport ||= height > 0;
        if (followsViewport) {
            setHeight(height);
        }
    };
    visualViewport?.addEventListener('resize', onViewportChange);
    // The keyboard can already be open, after a reload
    onViewportChange();

    const onPluginEvent = (height: number) => {
        if (!followsViewport) {
            setHeight(height);
        }
    };
    plugin.addListener('keyboardWillShow', info => onPluginEvent(info.keyboardHeight)).catch(console.error);
    plugin.addListener('keyboardWillHide', () => onPluginEvent(0)).catch(console.error);

    if (platform === 'android') {
        document.addEventListener('visibilitychange', () => {
            // Android opens the keyboard again for a field that kept its focus
            if (document.visibilityState === 'visible' && !document.activeElement?.matches(textFields)) {
                onPluginEvent(0);
            }
        });
    }
}
