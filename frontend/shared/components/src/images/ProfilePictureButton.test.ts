import { File as FileStruct, Image, Resolution } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { Validator } from '../errors/Validator';
import ProfilePictureButton from './ProfilePictureButton.vue';

function createImage() {
    const file = new FileStruct({ id: 'file', server: 'https://cdn.example.com', path: 'photo.png', size: 100 });
    return Image.create({ source: file, resolutions: [new Resolution({ file, width: 240, height: 240 })] });
}

function setup(props: { image: Image | null; menu?: boolean }) {
    const request = vi.fn();
    const save = vi.fn();
    const validator = new Validator();
    const { container } = render(ProfilePictureButton, {
        props: { ...props, save, validator },
        global: {
            directives: { tooltip: {} },
            provide: { $context: { optionalAuthenticatedServer: { request } } },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });
    const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
    const chooseFile = vi.spyOn(input, 'click').mockImplementation(() => {});
    return { request, save, validator, input, chooseFile, button: container.querySelector('button')! };
}

test.each([
    { image: null, menu: true, chooses: 1 },
    { image: createImage(), menu: false, chooses: 1 },
    { image: createImage(), menu: true, chooses: 0 },
])('asks for a photo immediately, except with a menu for the current picture ($chooses)', async ({ image, menu, chooses }) => {
    const { button, chooseFile } = setup({ image, menu });

    await userEvent.click(button);

    expect(chooseFile).toHaveBeenCalledTimes(chooses);
});

test('the form can not be saved while a photo uploads', async () => {
    const { request, save, validator, input } = setup({ image: null });
    let finish = (_: unknown) => {};
    request.mockReturnValue(new Promise(resolve => finish = resolve));

    // A vector is uploaded without the editor
    await userEvent.upload(input, new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'photo.svg', { type: 'image/svg+xml' }));
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    expect(await validator.validate()).toBe(false);

    const image = createImage();
    finish({ data: image });
    await vi.waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(image));
    await vi.waitFor(async () => expect(await validator.validate()).toBe(true));
});

test('a photo can be dropped on the button', async () => {
    const { request, save, button } = setup({ image: null });
    const image = createImage();
    request.mockResolvedValue({ data: image });

    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'photo.svg', { type: 'image/svg+xml' }));
    button.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));

    await vi.waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(image));
});
