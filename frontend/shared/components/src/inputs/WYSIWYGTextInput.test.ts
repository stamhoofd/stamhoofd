import { RichText } from '@stamhoofd/structures';
import { userEvent } from 'vitest/browser';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';

import WYSIWYGTextInput from './WYSIWYGTextInput.vue';

function renderInput(modelValue: RichText) {
    return render(WYSIWYGTextInput, {
        props: { modelValue },
        global: {
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $isMobile: false,
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });
}

function lastModelValue(result: ReturnType<typeof renderInput>) {
    return result.emitted<[RichText]>('update:modelValue')?.at(-1)?.[0];
}

async function getEditor() {
    return await vi.waitFor(() => {
        const element = document.querySelector<HTMLElement>('.wysiwyg-text-input .ProseMirror');
        expect(element).not.toBeNull();
        return element!;
    });
}

function doc(text: string) {
    return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
}

test('WYSIWYGTextInput loads the json when there is one', async () => {
    const result = renderInput(RichText.create({ html: '<p>Uit html</p>', text: 'Uit html', json: doc('Uit json') }));
    expect((await getEditor()).textContent).toBe('Uit json');
    await result.unmount();
});

test.each([
    ['is empty', {}],
    ['is no document', { a: 1 }],
    ['is a list of nodes', [{ type: 'paragraph' }]],
    ['is only a part of a document', { type: 'paragraph', content: [{ type: 'text', text: 'Uit json' }] }],
    ['has a node the editor does not know', { type: 'doc', content: [{ type: 'unknown' }] }],
    ['has a node in the wrong place', { type: 'doc', content: [{ type: 'text', text: 'Uit json' }] }],
    ['has a link that is not a string', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Uit json', marks: [{ type: 'link', attrs: { href: 5 } }] }] }] }],
])('WYSIWYGTextInput loads the html when the json %s', async (_, json) => {
    const result = renderInput(RichText.create({ html: '<p>Uit html</p>', text: 'Uit html', json }));
    expect((await getEditor()).textContent).toBe('Uit html');
    await result.unmount();
});

test('WYSIWYGTextInput loads every line of a text without html', async () => {
    const result = renderInput(RichText.create({ text: 'Eerste <b>\nTweede' }));
    const editor = await getEditor();
    expect(Array.from(editor.querySelectorAll('p')).map(p => p.textContent)).toEqual(['Eerste <b>', 'Tweede']);
    await result.unmount();
});

test('WYSIWYGTextInput emits the html, text and json of what was typed', async () => {
    const result = renderInput(RichText.create({ html: '<p>Hallo</p>', text: 'Hallo' }));
    await userEvent.click(await getEditor());
    await userEvent.keyboard('{End}!');

    await vi.waitFor(() => expect(lastModelValue(result)?.text).toBe('Hallo!'));
    expect(lastModelValue(result)?.html).toBe('<p>Hallo!</p>');
    expect(lastModelValue(result)?.json).toEqual(doc('Hallo!'));
    await result.unmount();
});

test.each([
    ['without json', RichText.create({ html: '<p>Hallo</p>', text: 'Hallo' })],
    // The database does not keep the order of the keys
    ['with json', RichText.create({
        html: '<p>Hallo</p>',
        text: 'Hallo',
        json: { content: [{ content: [{ text: 'Hallo', type: 'text' }], type: 'paragraph' }], type: 'doc' },
    })],
])('WYSIWYGTextInput emits the original value when a change is undone, %s', async (_, original) => {
    const result = renderInput(original);
    await userEvent.click(await getEditor());
    await userEvent.keyboard('{End}!');
    await vi.waitFor(() => expect(lastModelValue(result)?.text).toBe('Hallo!'));

    await userEvent.keyboard('{Backspace}');
    await vi.waitFor(() => expect(lastModelValue(result)?.text).toBe('Hallo'));
    expect(JSON.stringify(lastModelValue(result)?.json)).toBe(JSON.stringify(original.json));
    await result.unmount();
});

test('WYSIWYGTextInput emits the original text and json when a change is undone after the value was changed in place', async () => {
    const original = RichText.create({ html: '<p>Hallo</p>', text: 'Hallo', json: doc('Hallo') });
    const result = renderInput(original);
    await userEvent.click(await getEditor());
    await userEvent.keyboard('{End}!');
    await vi.waitFor(() => expect(lastModelValue(result)?.text).toBe('Hallo!'));

    // What happens to the edited structure after a save
    original.deepSet(lastModelValue(result)!);
    await userEvent.keyboard('{Backspace}');
    await vi.waitFor(() => expect(result.emitted('update:modelValue')).toHaveLength(2));
    expect(lastModelValue(result)?.text).toBe('Hallo');
    expect(lastModelValue(result)?.json).toEqual(doc('Hallo'));
    await result.unmount();
});
