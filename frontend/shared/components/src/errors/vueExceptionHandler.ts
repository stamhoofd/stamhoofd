import type { App, ComponentPublicInstance } from 'vue';
import { vueIntegration } from '@sentry/vue';
import { configureVueExceptions } from './vue-exceptions.js';
import { reportException, isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { ErrorBox } from './ErrorBox';
import { findFormErrors, formDisplayError } from './useErrors';
import type { ExceptionArtifacts, ExceptionDeployment } from '@stamhoofd/common-errors';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { logger } from '../logger';

declare const __STAM_ERRORS_DEPLOYMENT__: ExceptionDeployment | null;
declare const __STAM_OWNED_EXCEPTION_ARTIFACT__: ExceptionArtifacts;
let client: ReturnType<typeof configureVueExceptions>;

export function installBrowserExceptions(app: App): void {
    if (AppManager.shared.isNative || typeof __STAM_ERRORS_DEPLOYMENT__ === 'undefined' || !__STAM_ERRORS_DEPLOYMENT__) return;
    if (client) {
        // Each calculator element creates a Vue app; global capture is shared by the page.
        vueIntegration({ app, attachProps: false }).setup?.(client);
        return;
    }
    client = configureVueExceptions(app, __STAM_ERRORS_DEPLOYMENT__, url => typeof __STAM_OWNED_EXCEPTION_ARTIFACT__ === 'function' ? __STAM_OWNED_EXCEPTION_ARTIFACT__(url) : undefined);
}

// Vue uses descriptions in development and error-reference URLs in production.
const eventHandlers = new Set([
    'native event handler', 'component event handler',
    'https://vuejs.org/error-reference/#runtime-5', 'https://vuejs.org/error-reference/#runtime-6',
]);

export function vueExceptionHandler(error: unknown, component: ComponentPublicInstance | null, info: string): void {
    if (eventHandlers.has(info)) {
        if (Request.isAbortError(error)) return;
        const form = findFormErrors(component?.$ ?? null);
        if (form) {
            form.errorBox = new ErrorBox(formDisplayError(error));
        } else {
            Toast.fromError(formDisplayError(error)).show();
        }
        if (isSimpleError(error) || isSimpleErrors(error)) return;
    }
    if (!client) {
        void reportException({
            error,
            boundary: AppManager.shared.isNative ? 'capacitor.webview.vue' : 'browser.vue',
            logger,
        });
    }
    console.error('Vue caught an exception');
    if (import.meta.env.DEV) throw error;
}
