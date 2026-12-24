import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { RenderResult } from 'vitest-browser-vue';
import ToastBox from '../overlays/ToastBox.vue';
import UploadFileButton from './UploadFileButton.vue';

const rendered: RenderResult<any>[] = [];

afterEach(async () => {
    for (const result of rendered.splice(0)) {
        await result.unmount();
    }
});

function renderComponent(props: Record<string, unknown>, request: () => Promise<unknown>) {
    const global = {
        provide: {
            $context: { authenticatedServer: { request } },
        },
        config: {
            globalProperties: {
                $t: (globalThis as any).$t,
            } as any,
        },
    };
    rendered.push(render(ToastBox, { global }));
    const result = render(UploadFileButton, { props, global });
    rendered.push(result);
    return result;
}

/**
 * Selects a file directly in the browser. `userEvent.upload` sends the content to the test runner and
 * back, which can take longer than its timeout for the large files these tests need.
 */
function selectFile(file: File) {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
}

test('Refuses a file above the limit with a message that states that limit', async () => {
    const request = vi.fn();
    renderComponent({ maxSize: 9.5 * 1024 * 1024 }, request);

    const file = new File([new Uint8Array(12 * 1024 * 1024)], 'groot.pdf', { type: 'application/pdf' });
    selectFile(file);

    await vi.waitFor(() => {
        expect(document.querySelector('.toast-view')?.textContent).toContain('maximaal 9,5 MB groot');
    });
    expect(request).not.toHaveBeenCalled();
});

test('States the default limit of 20 MB', async () => {
    const request = vi.fn();
    renderComponent({}, request);

    const file = new File([new Uint8Array(21 * 1024 * 1024)], 'groot.pdf', { type: 'application/pdf' });
    selectFile(file);

    await vi.waitFor(() => {
        expect(document.querySelector('.toast-view')?.textContent).toContain('maximaal 20 MB groot');
    });
    expect(request).not.toHaveBeenCalled();
});

test('Uploads a file under the limit', async () => {
    const request = vi.fn().mockResolvedValue({ data: { id: 'file' } });
    const result = renderComponent({ maxSize: 9.5 * 1024 * 1024 }, request);

    const file = new File([new Uint8Array(9 * 1024 * 1024)], 'klein.pdf', { type: 'application/pdf' });
    selectFile(file);

    await vi.waitFor(() => {
        expect(result.emitted('change')).toHaveLength(1);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.toast-view')).toBeNull();
});

test('Rounds the limit in the message down', async () => {
    renderComponent({ maxSize: 9.96 * 1024 * 1024 }, vi.fn());

    const file = new File([new Uint8Array(12 * 1024 * 1024)], 'groot.pdf', { type: 'application/pdf' });
    selectFile(file);

    await vi.waitFor(() => {
        expect(document.querySelector('.toast-view')?.textContent).toContain('maximaal 9,9 MB groot');
    });
});

test('Clears the selection of a refused file, so it can be chosen again', async () => {
    renderComponent({ maxSize: 9.5 * 1024 * 1024 }, vi.fn());

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([new Uint8Array(12 * 1024 * 1024)], 'groot.pdf', { type: 'application/pdf' });
    selectFile(file);

    await vi.waitFor(() => {
        expect(document.querySelector('.toast-view')).not.toBeNull();
    });
    expect(input.value).toBe('');
});
