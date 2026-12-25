import { File as StructFile, Image, Resolution } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import { Validator } from '../errors/Validator';
import UploadButton from './UploadButton.vue';

function dropFile(target: Element) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([new Uint8Array(10)], 'photo.png', { type: 'image/png' }));
    const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer });
    target.dispatchEvent(event);
    return event;
}

/** A list item that chooses an image, with the button in it */
function renderInLabel() {
    const file = new StructFile({ id: 'file', server: 'https://cdn.example.com', path: 'photo.png', size: 100 });
    const image = Image.create({ id: 'image', source: file, resolutions: [new Resolution({ file, width: 100, height: 100 })] });
    const request = vi.fn().mockResolvedValue({ data: image });
    const update = vi.fn();
    const validator = new Validator();
    const Row = defineComponent(() => () => [
        h('label', { 'data-testid': 'row' }, [h('span', { 'data-testid': 'icon' }), h(UploadButton, { 'elementName': 'div', 'modelValue': null, validator, 'onUpdate:modelValue': update })]),
        h('p', { 'data-testid': 'outside' }),
    ]);
    render(Row, { global: { provide: { $context: { optionalAuthenticatedServer: { request } } } } });
    return { image, request, update, validator, find: (id: string) => document.querySelector(`[data-testid="${id}"]`)! };
}

test('A file can be dropped on the whole label around the button', async () => {
    const { image, update, find } = renderInLabel();

    dropFile(find('icon'));

    await vi.waitFor(() => expect(update).toHaveBeenCalledWith(image));
});

test('A file dropped next to the button does nothing, and does not open in the browser', () => {
    const { request, find } = renderInLabel();

    expect(dropFile(find('outside')).defaultPrevented).toBe(true);
    expect(request).not.toHaveBeenCalled();
});

test('The form can not be saved while uploading', async () => {
    const { image, request, validator, find } = renderInLabel();
    let finish = (_: unknown) => {};
    request.mockReturnValue(new Promise(resolve => finish = resolve));

    dropFile(find('row'));
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    expect(await validator.validate()).toBe(false);

    finish({ data: image });
    await vi.waitFor(async () => expect(await validator.validate()).toBe(true));
});
