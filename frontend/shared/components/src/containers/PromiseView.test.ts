import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { setExceptionReporter } from '@stamhoofd/common-errors';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { defineComponent, h } from 'vue';
import { renderInModalStack } from '../../tests/helpers/openFilterSheet';
import PromiseView from './PromiseView.vue';

const Loaded = defineComponent({ setup: () => () => h('p', 'Geladen') });
const reporter = vi.fn();

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setExceptionReporter(reporter);
});

afterEach(() => {
    setExceptionReporter(undefined);
    reporter.mockReset();
    vi.restoreAllMocks();
});

async function renderPromise(promise: () => Promise<unknown>) {
    await renderInModalStack(new ComponentWithProperties(PromiseView, { promise }));
}

test('shows the view that the promise resolves to', async () => {
    await renderPromise(async () => new ComponentWithProperties(Loaded));

    await expect.element(page.getByText('Geladen')).toBeInTheDocument();
    expect(reporter).not.toHaveBeenCalled();
});

test('keeps loading without an error when the promise navigated away', async () => {
    const promise = vi.fn(async () => null);
    await renderPromise(promise);

    await vi.waitFor(() => expect(promise).toHaveBeenCalledOnce());
    // Long enough for the error of the next test to appear
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(document.querySelector('.error-box')).toBeNull();
    expect(reporter).not.toHaveBeenCalled();
});

test('shows and reports an error when the promise forgets to return a view', async () => {
    await renderPromise(async () => undefined);

    await vi.waitFor(() => expect(document.querySelector('.error-box')).not.toBeNull());
    expect(reporter).toHaveBeenCalledExactlyOnceWith('browser.promise_view.load', expect.objectContaining({ message: 'Missing component in promise' }));
});
