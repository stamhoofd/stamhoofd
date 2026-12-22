import { SimpleError } from '@stamhoofd/common-errors';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { type Component, h, nextTick, ref } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import STErrorsInput from '../errors/STErrorsInput.vue';
import STInputBox from './STInputBox.vue';

function renderBox(props: Record<string, unknown> = {}, slots: Record<string, () => unknown> = {}) {
    return render(() => h(STInputBox, { errorBox: null, ...props }, { default: () => h('input'), ...slots }), {
        global: {
            config: { globalProperties: { $t: (value: string) => value } as any },
        },
    });
}

function errorBoxFor(field: string, human: string) {
    return new ErrorBox(new SimpleError({ code: 'invalid_field', message: human, human, field }));
}

test('renders the title, the right slot and the field in the legacy markup', () => {
    const { container } = renderBox({ title: 'Naam', class: 'max' }, { right: () => h('button', 'Help') });
    const box = container.querySelector('.st-input-box')!;

    expect(box.getAttribute('data-testid')).toBe('input-errors');
    expect([...box.classList].sort()).toEqual(['max', 'st-input-box']);
    expect([...box.children].map(child => child.tagName)).toEqual(['H4', 'DIV', 'DIV']);

    const title = box.children[0] as HTMLElement;
    expect(title.style.display).toBe('flex');
    expect(title.querySelector(':scope > label')!.textContent).toBe('Naam');
    expect(title.querySelector(':scope > .right > button')!.textContent).toBe('Help');

    expect(box.children[1].className).toBe('');
    expect(box.children[1].querySelector(':scope > input')).not.toBeNull();
    expect(box.children[2].children.length).toBe(0);
});

test('hides the title and keeps an empty right container without a title', () => {
    const { container } = renderBox({ indent: true });
    const box = container.querySelector('.st-input-box')!;

    expect([...box.classList].sort()).toEqual(['indent', 'noTitle', 'st-input-box']);
    expect((box.children[0] as HTMLElement).style.display).toBe('none');
    expect(box.querySelector(':scope > h4 > .right')!.children.length).toBe(0);
    expect(box.children[1].className).toBe('without-title');
});

test('has the styles of the input box', () => {
    const { container } = renderBox({ title: 'Naam' });
    const box = container.querySelector('.st-input-box')!;

    expect(getComputedStyle(box).paddingTop).toBe('10px');
    expect(getComputedStyle(box.querySelector('h4')!).marginTop).toBe('0px');
});

test('keeps list spacing in legacy forms', () => {
    const { container } = render(() => h('div', [
        h('div', { class: 'st-list' }),
        h(STInputBox, { title: 'Opties', errorBox: null }, { default: () => h('div', { class: 'st-list' }) }),
    ]));
    const box = container.querySelector('.st-input-box')!;
    expect(getComputedStyle(box).paddingTop).toBe('15px');
    expect(getComputedStyle(box).paddingBottom).toBe('5px');
    expect(getComputedStyle(box.querySelector('.st-list')!).marginTop).toBe('2px');
});

test('shows the errors of its fields from the error box', async () => {
    const { container } = renderBox({ title: 'Naam', errorFields: 'name', errorBox: errorBoxFor('name', 'Vul een naam in') });
    const box = container.querySelector('.st-input-box')!;

    await vi.waitFor(() => expect(box.querySelector('[data-testid="input-error"]')).not.toBeNull());
    expect(box.classList.contains('input-errors')).toBe(true);
    expect(box.querySelector(':scope > div:last-child .error-box-parent > .error-box')!.textContent!.trim()).toBe('Vul een naam in');
});

test('ignores errors of other fields', async () => {
    const { container } = renderBox({ title: 'Naam', errorFields: 'name', errorBox: errorBoxFor('email', 'Ongeldig e-mailadres') });
    const box = container.querySelector('.st-input-box')!;

    await new Promise(resolve => setTimeout(resolve, 50));
    expect(box.querySelector('[data-testid="input-error"]')).toBeNull();
    expect(box.classList.contains('input-errors')).toBe(false);
});

test('adds the errors of the parent error box to its own', async () => {
    const { container } = renderBox({
        errorFields: 'name',
        errorBox: errorBoxFor('name', 'Vul een naam in'),
        parentErrorBox: errorBoxFor('name', 'Naam bestaat al'),
    });

    await vi.waitFor(() => expect(container.querySelectorAll('[data-testid="input-error"]').length).toBe(2));
    expect(container.textContent).toContain('Vul een naam in');
    expect(container.textContent).toContain('Naam bestaat al');
});

test('keeps the errors when it renders again', async () => {
    const title = ref('Naam');
    const errorBox = errorBoxFor('name', 'Vul een naam in');
    const parentErrorBox = errorBoxFor('name', 'Naam bestaat al');
    const { container } = render(() => h(STInputBox, { title: title.value, errorFields: 'name', errorBox, parentErrorBox }, () => h('input')), {
        global: {
            config: { globalProperties: { $t: (value: string) => value } as any },
        },
    });
    await vi.waitFor(() => expect(container.querySelectorAll('[data-testid="input-error"]').length).toBe(2));

    title.value = 'Voornaam';
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 400));

    expect(container.querySelector('label')!.textContent).toBe('Voornaam');
    expect(container.querySelectorAll('[data-testid="input-error"]').length).toBe(2);
});

test('passes the id of the label to the field', async () => {
    const screen = render(() => h(STInputBox, { title: 'Naam', errorBox: null }, {
        default: ({ id }: { id: string }) => h('input', { id }),
    }));

    await expect.element(screen.getByRole('textbox', { name: 'Naam' })).toBeVisible();
});

test.each([
    ['STInputBox', STInputBox],
    ['STErrorsInput', STErrorsInput],
])('%s has 5 px above, between and below several errors', async (_, component) => {
    const { container } = render(() => h(component as Component, {
        errorFields: 'name',
        errorBox: [errorBoxFor('name', 'Vul een naam in'), errorBoxFor('name', 'Naam bestaat al')],
    }, { default: () => h('input') }), {
        global: {
            // The test utils replace a transition by an extra element, which the app does not have
            stubs: { transition: false },
            config: { globalProperties: { $t: (value: string) => value } as any },
        },
    });
    await vi.waitFor(() => expect(container.querySelectorAll('[data-testid="input-error"]').length).toBe(2));
    // The enter transition animates the height
    await vi.waitFor(() => expect(container.querySelector('.error-box-transition-enter-active')).toBeNull());
    const list = container.querySelector('[data-testid="input-errors"] > div:last-child')!.getBoundingClientRect();
    const boxes = [...container.querySelectorAll('[data-testid="input-error"]')].map(box => box.getBoundingClientRect());

    expect(boxes[0].top - list.top).toBeCloseTo(5);
    expect(boxes[1].top - boxes[0].bottom).toBeCloseTo(5);
    expect(list.bottom - boxes[1].bottom).toBeCloseTo(5);
});
