import { SimpleError } from '@stamhoofd/common-errors';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STErrorBox from './STErrorBox.vue';

test('Grows with its text when it gets narrower after it appeared', async () => {
    const container = document.createElement('div');
    container.style.width = '600px';
    document.body.appendChild(container);

    render(STErrorBox, {
        container,
        props: {
            error: new SimpleError({
                code: 'invalid_field',
                message: 'Dit bestand is niet digitaal ondertekend. Een afdruk, een scan of een foto kan niet gecontroleerd worden. Laad het originele pdf-bestand op.',
            }),
        },
        global: {
            // The height is set by the transition, which the test utils leave out by default
            stubs: { transition: false },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                } as any,
            },
        },
    });

    const content = container.querySelector<HTMLElement>('.error-box-parent')!;
    const wrapper = content.parentElement!;

    await vi.waitFor(() => {
        expect(wrapper.style.opacity).toBe('1');
    });
    await new Promise(resolve => setTimeout(resolve, 500));

    container.style.width = '200px';

    expect(content.offsetHeight).toBeGreaterThan(60);
    expect(wrapper.offsetHeight).toBe(content.offsetHeight);
});
