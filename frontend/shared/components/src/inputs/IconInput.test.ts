import { Validator } from '#errors/Validator.ts';
import { File as StructFile, Image } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import IconInput from './IconInput.vue';

afterEach(() => {
    vi.restoreAllMocks();
});

test('nothing else can be chosen or saved while an own image uploads', async () => {
    vi.spyOn(StructFile.prototype, 'getPublicPath').mockReturnValue('data:image/gif;base64,R0lGODlhAQABAAAAACw=');
    const image = Image.create({ source: new StructFile({ id: 'logo', server: 'https://example.com', path: 'logo.png', size: 10 }) });
    let finishUpload!: (response: { data: Image }) => void;
    const upload = new Promise<{ data: Image }>((resolve) => {
        finishUpload = resolve;
    });
    const present = vi.fn().mockResolvedValue(undefined);
    const validator = new Validator();
    const update = vi.fn();
    render(IconInput, {
        props: { 'modelValue': null, 'color': null, 'defaultLook': { icon: { icon: 'calendar' }, color: '#6b6b6b' }, validator, 'onUpdate:modelValue': update },
        global: {
            provide: { $context: { optionalAuthenticatedServer: { request: () => upload } }, reactive_navigation_present: present },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });
    const picker = page.getByTestId('icon-picker');
    await picker.click();
    await vi.waitFor(() => expect(present).toHaveBeenCalled());
    present.mock.calls[0][0].components[0].properties.root.properties.uploadHandler(new File([new Uint8Array(10)], 'logo.png', { type: 'image/png' }));

    await expect.element(picker).toBeDisabled();
    expect(await validator.validate()).toBe(false);

    finishUpload({ data: image });
    await expect.element(picker).toBeEnabled();
    expect(await validator.validate()).toBe(true);
    expect(update).toHaveBeenCalledOnce();
    expect(update.mock.calls[0][0]).toMatchObject({ name: null, svg: null, image });
});
