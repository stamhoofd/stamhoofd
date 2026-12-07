import { setExceptionReporter } from '@stamhoofd/common-errors';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { afterEach, expect, it } from 'vitest';
import { createApp, defineComponent } from 'vue';
import { VueGlobalHelper } from '../VueGlobalHelper';

afterEach(() => setExceptionReporter(undefined));

it.each(['web', 'ios', 'android'] as const)('projects the Vue exception on %s without its component context', async (platform) => {
    const originalPlatform = AppManager.shared.platform;
    const sink = vi.fn();
    try {
        AppManager.shared.platform = platform;
        setExceptionReporter(sink);
        const defect = new RangeError('canary-member', { cause: new Error('canary-password') });
        defect.stack = 'at canary-component (https://example.invalid/?key=canary-health:1:1)';
        const app = createApp(defineComponent({
            props: { recipient: String },
            data: () => ({ payment: 'canary-payment' }),
            mounted() { throw defect; },
            render() { return null; },
        }), { recipient: 'canary-recipient' });
        VueGlobalHelper.setup(app);
        const installed = app.config.errorHandler!;
        app.config.errorHandler = (...args) => {
            // Vue must finish its mounted-hook queue after the development debugger rethrow.
            expect(Reflect.get(args[1]!.$props, 'recipient')).toBe('canary-recipient');
            expect(Reflect.get(args[1]!.$data, 'payment')).toBe('canary-payment');
            expect(() => installed(...args)).toThrow(defect);
        };
        app.mount(document.createElement('div'));
        app.unmount();
        expect(sink).toHaveBeenCalledWith(platform === 'web' ? 'browser.vue' : 'capacitor.webview.vue', defect);
    } finally {
        AppManager.shared.platform = originalPlatform;
    }
});
