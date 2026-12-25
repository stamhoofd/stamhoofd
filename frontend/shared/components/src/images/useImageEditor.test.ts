import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { File as FileStruct, Image as ImageStruct, Resolution, ResolutionRequest } from '@stamhoofd/structures';
import type { ImageCrop } from '@stamhoofd/ui/inputs/imageCrop.ts';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import type { ImageFormat } from './imageFormats.ts';
import { defaultImageFormats, squareImageFormats } from './imageFormats.ts';
import { providePickedPhotos, useImageEditor } from './useImageEditor.ts';

type Editor = ReturnType<typeof useImageEditor>;
type EditorProps = { initialCrop: ImageCrop | null; formats: ImageFormat[]; save: (crop: ImageCrop) => Promise<void>; onClose: () => void };

const crop = { x: 100, y: 50, width: 200, height: 200 };
let uploads = 0;

function createImage() {
    uploads++;
    const file = new FileStruct({ id: 'file-' + uploads, server: 'https://cdn.example.com', path: 'photo.jpg', size: 100 });
    return ImageStruct.create({ id: 'image-' + uploads, source: file, resolutions: [new Resolution({ file, width: 100, height: 100 })] });
}

async function createPhoto() {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 400;
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/jpeg'));
    return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
}

/** Two inputs for the same image in one view. The view of the editor itself is not shown. */
function setup(options: { share: boolean; formats?: ImageFormat[] }) {
    const upload = vi.fn((_file: File, _crop: ImageCrop | null) => Promise.resolve(createImage()));
    const request = vi.fn().mockRejectedValue(new Error('No access'));
    const present = vi.fn((_options: { components: ComponentWithProperties[] }) => Promise.resolve());
    const save = vi.fn((_image: ImageStruct) => Promise.resolve());
    const editors: Editor[] = [];

    const Input = defineComponent(() => {
        editors.push(useImageEditor({ aspectRatio: 1, formats: () => options.formats ?? null, resolutions: () => [ResolutionRequest.create({ width: 100, height: 100 })], upload, save }));
        return () => null;
    });
    const Form = defineComponent(() => {
        if (options.share) {
            providePickedPhotos();
        }
        return () => [h(Input), h(Input)];
    });
    render(Form, { global: { provide: { $context: { authenticatedServer: { request } }, reactive_navigation_present: present } } });

    /** The properties of the editor that opens */
    async function opened(count: number) {
        await expect.poll(() => present.mock.calls.length).toBe(count);
        return present.mock.calls[count - 1][0].components[0].properties as EditorProps;
    }
    return { upload, save, request, editors, opened };
}

test('uploads the chosen part, and starts from the whole photo and that part afterwards', async () => {
    const { upload, editors: [editor], opened } = setup({ share: false });
    const photo = await createPhoto();

    const first = editor.editFile(photo);
    await (await opened(1)).save(crop);
    const image = (await first)!;
    expect(upload).toHaveBeenLastCalledWith(photo, crop);

    const second = editor.editImage(image);
    const view = await opened(2);
    expect(view.initialCrop).toEqual(crop);
    await view.save({ ...crop, width: 400, height: 400, y: 0 });
    expect((await second)!.id).not.toBe(image.id);
    expect(upload.mock.calls.map(([file]) => file)).toEqual([photo, photo]);
});

test('uploads nothing without a change, or when the editor is closed', async () => {
    const { upload, editors: [editor], opened } = setup({ share: false });
    const closed = editor.editFile(await createPhoto());
    (await opened(1)).onClose();
    expect(await closed).toBeNull();

    const first = editor.editFile(await createPhoto());
    await (await opened(2)).save(crop);
    const image = (await first)!;
    const unchanged = editor.editImage(image);
    await (await opened(3)).save(crop);

    expect(await unchanged).toBeNull();
    expect(upload).toHaveBeenCalledTimes(1);
});

test('the user can save again after a failed upload', async () => {
    const { upload, editors: [editor], opened } = setup({ share: false });
    upload.mockRejectedValueOnce(new Error('Offline'));

    const result = editor.editFile(await createPhoto());
    const view = await opened(1);
    await expect(view.save(crop)).rejects.toThrow('Offline');
    await view.save(crop);

    expect(await result).toBeInstanceOf(ImageStruct);
});

test('saves the image before the editor closes, so the user can try again when that fails', async () => {
    const { save, editors: [editor], opened } = setup({ share: false });
    save.mockRejectedValueOnce(new Error('Offline'));

    const result = editor.editFile(await createPhoto());
    const view = await opened(1);
    await expect(view.save(crop)).rejects.toThrow('Offline');
    await view.save(crop);

    expect(save).toHaveBeenLastCalledWith(await result);
});

test('closing the editor during the upload saves nothing', async () => {
    const { upload, save, editors: [editor], opened } = setup({ share: false });
    let finish = (_image: ImageStruct) => {};
    upload.mockReturnValueOnce(new Promise(resolve => finish = resolve));

    const result = editor.editFile(await createPhoto());
    const view = await opened(1);
    const saving = view.save(crop);
    view.onClose();
    finish(createImage());
    await saving;

    expect(await result).toBeNull();
    expect(save).not.toHaveBeenCalled();
});

test('inputs of one view only share the picked photo when the view provides it', async () => {
    for (const share of [true, false]) {
        const { request, editors: [picker, cropper], opened } = setup({ share });
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(FileStruct.prototype, 'getPublicPath').mockReturnValue('data:text/plain,');

        const first = picker.editFile(await createPhoto());
        await (await opened(1)).save(crop);
        const image = (await first)!;

        const second = cropper.editImage(image).catch(() => null);
        if (share) {
            expect((await opened(2)).initialCrop).toEqual(crop);
        } else {
            await second;
        }
        // Without the picked photo, the original of the uploaded part is requested
        expect(request).toHaveBeenCalledTimes(share ? 0 : 1);
        vi.restoreAllMocks();
    }
});

test('an uploaded vector is cropped from its original, and not from a small resolution', async () => {
    const { upload, request, editors: [editor], opened } = setup({ share: false });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="red"/></svg>';
    request.mockResolvedValue({ data: createImage().source });
    vi.spyOn(FileStruct.prototype, 'getPublicPath').mockReturnValue('data:image/svg+xml,' + encodeURIComponent(svg));

    const result = editor.editImage(createImage());
    await (await opened(1)).save(crop);
    await result;

    const bitmap = await createImageBitmap(upload.mock.calls[0][0]);
    expect([bitmap.width, bitmap.height]).toEqual([3000, 1500]);
    vi.restoreAllMocks();
});

test.each([
    { formats: squareImageFormats, suggested: squareImageFormats },
    { formats: undefined, suggested: defaultImageFormats },
])('suggests the formats of the input, or the general list without them', async ({ formats, suggested }) => {
    const { editors: [editor], opened } = setup({ share: false, formats });

    void editor.editFile(await createPhoto());

    const view = await opened(1);
    expect(view.formats).toEqual(suggested);
    view.onClose();
});
