import { setExceptionReporter, SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { afterEach, expect, it } from 'vitest';
import { createApp, defineComponent, h } from 'vue';
import { VueGlobalHelper } from '../VueGlobalHelper';
import STInputBox from '../inputs/STInputBox.vue';
import STErrorsDefault from './STErrorsDefault.vue';
import { useErrors } from './useErrors';

afterEach(() => setExceptionReporter(undefined));

it('keeps handled feedback separate from the original exception submitted to the sink', () => {
    const form = useErrors();
    const sink = vi.fn();
    setExceptionReporter(sink);
    const invalid = new SimpleErrors(new SimpleError({ code: 'invalid', message: 'Invalid name', field: 'name' }));
    form.handle({ error: invalid });
    expect(form.errorBox?.forFields(['name']).getHuman()).toBe('Invalid name');

    const message = 'Charge completed; summary unavailable';
    form.handle({ error: new SimpleError({ code: 'network_timeout', message: 'Timeout' }), message });
    expect(form.errorBox?.remaining.getHuman()).toBe(message);
    const previous = form.errorBox;
    form.handle({ error: new SimpleError({ code: 'network_abort', message: 'Cancelled' }), message });
    expect(form.errorBox).toBe(previous);
    form.handle({ error: 'private thrown value' });
    expect(form.errorBox?.remaining.getHuman()).toBe($t('Er is iets misgegaan.'));
    expect(sink).not.toHaveBeenCalled();

    const error = new TypeError('private exception message');
    form.handle({ error, message });
    expect(form.errorBox?.remaining.getHuman()).toBe(message);
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink).toHaveBeenCalledWith('browser.form', error);
});

it('routes click and emitted save failures to fields in the nearest registered form', async () => {
    const submit = defineComponent({
        emits: ['save'],
        setup(_, { emit }) {
            return () => h('button', { onClick: () => emit('save') });
        },
    });
    const dialog = defineComponent({
        setup() {
            useErrors();
            return () => h('section', [
                h(STErrorsDefault),
                h(STInputBox, { errorFields: 'name' }),
                h(submit, { onSave: () => Promise.reject(new SimpleError({ code: 'invalid', field: 'name', message: 'Invalid name' })) }),
            ]);
        },
    });
    const app = createApp(defineComponent({
        setup() {
            useErrors();
            return () => h('main', [
                h(STErrorsDefault),
                h('button', { onClick: () => Promise.reject(new SimpleError({ code: 'rejected', message: 'Request rejected' })) }),
                h(dialog),
            ]);
        },
    }));
    VueGlobalHelper.setup(app);
    const root = document.createElement('div');
    const sink = vi.fn();
    setExceptionReporter(sink);
    app.mount(root);
    try {
        const [outer, inner] = root.querySelectorAll('button');
        outer!.click();
        await vi.waitFor(() => expect(root.querySelector('main > .st-errors-default')?.textContent).toBe('Request rejected'));
        inner!.click();
        await vi.waitFor(() => expect(root.querySelector('section .input-errors')?.textContent).toContain('Invalid name'));
        expect(root.querySelector('section .st-errors-default')?.textContent).toBe('');
        expect(root.querySelector('main > .st-errors-default')?.textContent).toBe('Request rejected');
        expect(sink).not.toHaveBeenCalled();
    } finally {
        app.unmount();
    }
});

it('presents a safe action error while reporting the original defect once', async () => {
    const defect = new TypeError('private member data');
    const sink = vi.fn();
    setExceptionReporter(sink);
    const app = createApp(defineComponent({
        setup() {
            useErrors();
            return () => h('main', [
                h(STErrorsDefault),
                h('button', { onClick: () => Promise.reject(defect) }),
            ]);
        },
    }));
    VueGlobalHelper.setup(app);
    const handler = app.config.errorHandler!;
    app.config.errorHandler = (...args) => {
        expect(() => handler(...args)).toThrow(defect);
    };
    const root = document.createElement('div');
    app.mount(root);
    try {
        root.querySelector('button')!.click();
        await vi.waitFor(() => expect(root.textContent).toContain($t('Er is iets misgegaan.')));
        expect(root.textContent).not.toContain(defect.message);
        expect(sink).toHaveBeenCalledTimes(1);
        expect(sink.mock.calls[0]?.[1]).toBe(defect);
    } finally {
        app.unmount();
    }
});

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
