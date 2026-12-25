import { File as StructFile, Image, Resolution, ResolutionRequest } from '@stamhoofd/structures';
import { userEvent } from 'vitest/browser';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { RenderResult } from 'vitest-browser-vue';
import { Validator } from '../errors/Validator';
import ImageInput from './ImageInput.vue';

const validImageSrc = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/**
 * The image urls of the fixtures cannot be loaded in the browser (ImageComponent would then hide
 * the <img>), so serve a valid image and record which file paths were rendered.
 */
function mockPublicPaths() {
    const spy = vi.spyOn(StructFile.prototype, 'getPublicPath').mockImplementation(() => validImageSrc);
    return {
        renderedPaths: () => spy.mock.contexts.map(file => (file as StructFile).path),
    };
}

afterEach(() => {
    vi.restoreAllMocks();
});

function createImage(path: string, { width = 300, height = 300 }: { width?: number; height?: number } = {}): Image {
    const file = new StructFile({
        id: 'file-' + path,
        server: 'https://cdn.example.com',
        path,
        size: 100,
    });

    return Image.create({
        id: 'image-' + path,
        source: file,
        resolutions: [new Resolution({ file, width, height })],
    });
}

function renderComponent(props: Record<string, unknown> = {}, context?: unknown): RenderResult<any> {
    return render(ImageInput, {
        props: {
            title: 'Logo',
            ...props,
        },
        global: {
            config: { globalProperties: { $t: (key: string) => key } as any },
            provide: context === undefined ? {} : { $context: context },
        },
    });
}

function lastEmittedModelValue(result: RenderResult<any>): Image | null | undefined {
    const emitted = result.emitted<(Image | null)[]>('update:modelValue');
    if (emitted === undefined) {
        return undefined;
    }
    return emitted[emitted.length - 1][0];
}

test('Shows the upload icon when there is no value and no placeholder', () => {
    renderComponent({ modelValue: null });

    expect(document.querySelector('.icon.upload')).not.toBeNull();
    expect(document.querySelector('img')).toBeNull();
});

test('Shows the placeholder image when there is no value but a placeholder', async () => {
    const { renderedPaths } = mockPublicPaths();
    renderComponent({
        modelValue: null,
        placeholder: createImage('placeholder.png'),
        required: false,
    });

    // ImageComponent renders the <img> once it has measured its size
    await vi.waitFor(() => {
        expect(document.querySelector('img')?.getAttribute('src')).toBe(validImageSrc);
    });
    expect(renderedPaths()).toContain('placeholder.png');

    // The sync icon is shown for an optional input with a placeholder
    expect(document.querySelector('.icon.sync')).not.toBeNull();
});

test('Shows the uploaded image when there is a value', async () => {
    const { renderedPaths } = mockPublicPaths();
    renderComponent({ modelValue: createImage('logo.png') });

    // ImageComponent renders the <img> once it has measured its size
    await vi.waitFor(() => {
        expect(document.querySelector('img')?.getAttribute('src')).toBe(validImageSrc);
    });
    expect(renderedPaths()).toContain('logo.png');
});

test('Shows the trash icon for an optional input with a value', () => {
    renderComponent({ modelValue: createImage('logo.png'), required: false });

    expect(document.querySelector('.icon.trash')).not.toBeNull();
});

test('Does not show the trash icon for a required input', () => {
    renderComponent({ modelValue: createImage('logo.png'), required: true });

    expect(document.querySelector('.icon.trash')).toBeNull();
});

test('Removes the value when clicking an optional input that has a value', async () => {
    const result = renderComponent({ modelValue: createImage('logo.png'), required: false });

    await userEvent.click(document.querySelector('.image-input-box')!);

    expect(lastEmittedModelValue(result)).toBeNull();
});

test('Does not remove the value when clicking a required input', async () => {
    const result = renderComponent({ modelValue: createImage('logo.png'), required: true });

    await userEvent.click(document.querySelector('.image-input-box')!);

    expect(result.emitted()).not.toHaveProperty('update:modelValue');
});

test('Adds the square class when a square resolution is requested', () => {
    renderComponent({
        modelValue: null,
        resolutions: [ResolutionRequest.create({ width: 100, height: 100 })],
    });

    expect(document.querySelector('.image-input-box.square')).not.toBeNull();
});

test('Does not add the square class for a non-square resolution', () => {
    renderComponent({
        modelValue: null,
        resolutions: [ResolutionRequest.create({ width: 200, height: 100 })],
    });

    expect(document.querySelector('.image-input-box.square')).toBeNull();
});

test('Adds the dark class when the dark prop is set', () => {
    renderComponent({ modelValue: null, dark: true });

    expect(document.querySelector('.image-input-box.dark')).not.toBeNull();
});

test('Displays the image full width with auto height when there is a value', () => {
    renderComponent({ modelValue: createImage('logo.png') });

    // ImageComponent only renders the sizer when auto-height is enabled
    expect(document.querySelector('.image-component .sizer')).not.toBeNull();
});

test('Does not grow the box when there is no image', () => {
    renderComponent({ modelValue: null });

    expect(document.querySelector('.image-input-box.auto-height')).toBeNull();
});

test('Caps the image height when maxHeight is provided', () => {
    renderComponent({ modelValue: createImage('logo.png'), maxHeight: 200 });

    const imageComponent = document.querySelector<HTMLElement>('.image-component')!;
    expect(imageComponent.style.maxHeight).toBe('200px');
    // The default cap is not applied when an explicit value is given
    expect(document.querySelector('.image-input-box.default-max-height')).toBeNull();
});

test('Caps the image height to the default input height when maxHeight is omitted', () => {
    renderComponent({ modelValue: createImage('logo.png') });

    // The default cap is applied as an inline max-height on the image component
    expect(document.querySelector<HTMLElement>('.image-component')!.style.maxHeight).toBe('110px');
});

test('Does not cap the image height when maxHeight is explicitly null', () => {
    renderComponent({ modelValue: createImage('logo.png'), maxHeight: null });

    expect(document.querySelector('.image-input-box.default-max-height')).toBeNull();
    expect(document.querySelector<HTMLElement>('.image-component')!.style.maxHeight).toBe('');
});

test('Shows an error and does not upload when the file is too large', async () => {
    const request = vi.fn();
    renderComponent({ modelValue: null }, { optionalAuthenticatedServer: { request } });

    // 11 MB exceeds the 10 MB limit
    const file = new File([new Uint8Array(11 * 1024 * 1024)], 'big.png', { type: 'image/png' });
    await userEvent.upload(document.querySelector('input[type="file"]')!, file);

    await vi.waitFor(() => {
        expect(document.querySelector('.error-box')).not.toBeNull();
    });

    expect(request).not.toHaveBeenCalled();
});

test('Uploads the file and emits the resulting image', async () => {
    const uploadedImage = createImage('uploaded.png');
    const request = vi.fn().mockResolvedValue({ data: uploadedImage });

    const result = renderComponent({ modelValue: null }, { optionalAuthenticatedServer: { request } });

    const file = new File([new Uint8Array(10)], 'logo.png', { type: 'image/png' });
    await userEvent.upload(document.querySelector('input[type="file"]')!, file);

    await vi.waitFor(() => {
        expect(request).toHaveBeenCalledTimes(1);
    });

    // The image is uploaded to /upload-image
    expect(request.mock.calls[0][0]).toMatchObject({
        method: 'POST',
        path: '/upload-image',
    });

    await vi.waitFor(() => {
        expect(lastEmittedModelValue(result)).toBe(uploadedImage);
    });
});

test('Passes the private flag in the upload query when isPrivate is set', async () => {
    const request = vi.fn().mockResolvedValue({ data: createImage('uploaded.png') });

    renderComponent({ modelValue: null, isPrivate: true }, { optionalAuthenticatedServer: { request } });

    const file = new File([new Uint8Array(10)], 'logo.png', { type: 'image/png' });
    await userEvent.upload(document.querySelector('input[type="file"]')!, file);

    await vi.waitFor(() => {
        expect(request).toHaveBeenCalledTimes(1);
    });

    expect(request.mock.calls[0][0].query).toMatchObject({ private: true });
});

test('Uploads a vector as it is, because it can not be cropped', async () => {
    const uploadedImage = createImage('uploaded.png');
    const request = vi.fn().mockResolvedValue({ data: uploadedImage });
    const result = renderComponent({ modelValue: null, cropFormat: 1 }, { optionalAuthenticatedServer: { request } });

    const file = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'logo.svg', { type: 'image/svg+xml' });
    await userEvent.upload(document.querySelector('input[type="file"]')!, file);

    await vi.waitFor(() => {
        expect(lastEmittedModelValue(result)).toBe(uploadedImage);
    });
    expect(await ((request.mock.calls[0][0].body as FormData).get('file') as File).text()).toBe(await file.text());
});

test('A circle keeps its image when it is clicked, and has buttons to crop and remove it', async () => {
    const result = renderComponent({ modelValue: createImage('person.png'), required: false, circle: true, cropFormat: 1 });

    document.querySelector('.image-input-box')!.dispatchEvent(new MouseEvent('click', { cancelable: true }));
    expect(lastEmittedModelValue(result)).toBeUndefined();
    await expect.element(result.getByRole('button', { name: 'Bijsnijden' })).toBeVisible();

    await userEvent.click(result.getByRole('button', { name: 'Foto verwijderen' }));
    expect(lastEmittedModelValue(result)).toBeNull();
});

test('The form can not be saved while uploading, and the error disappears afterwards', async () => {
    const validator = new Validator();
    let finish = (_: unknown) => {};
    const request = vi.fn().mockReturnValue(new Promise(resolve => finish = resolve));
    renderComponent({ modelValue: null, validator }, { optionalAuthenticatedServer: { request } });
    await userEvent.upload(document.querySelector('input[type="file"]')!, new File([new Uint8Array(10)], 'logo.png', { type: 'image/png' }));
    await vi.waitFor(() => expect(request).toHaveBeenCalled());

    expect(await validator.validate()).toBe(false);
    await vi.waitFor(() => expect(document.querySelector('.error-box')).not.toBeNull());

    finish({ data: createImage('uploaded.png') });
    await vi.waitFor(() => expect(document.querySelector('.error-box')).toBeNull());
    expect(await validator.validate()).toBe(true);
});
