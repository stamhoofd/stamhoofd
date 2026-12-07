import { reportException } from '@stamhoofd/common-errors';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';

export function vueExceptionHandler(error: unknown) {
    void reportException(AppManager.shared.isNative ? 'capacitor.webview.vue' : 'browser.vue', error);
    console.error('Vue caught an exception');
    if (import.meta.env.DEV) throw error;
}
