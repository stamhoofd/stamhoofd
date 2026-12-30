import '@stamhoofd/scss/base/fonts.scss';
import '@stamhoofd/scss/components/icons.scss';
import '@stamhoofd/scss/elements/body.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import type { StatusOption } from './StatusOption.ts';
import STStatusPicker from './STStatusPicker.vue';

type Answer = 'present' | 'maybe' | 'absent';

const options: StatusOption<Answer>[] = [
    { value: 'present', label: 'Ik kom', icon: 'success', variant: 'success' },
    { value: 'maybe', label: 'Misschien', icon: 'help', variant: 'warning' },
    { value: 'absent', label: 'Ik kom niet', icon: 'canceled', variant: 'error' },
];

function renderPicker(props: { initial?: Answer | null; size?: 'small' | 'medium'; labels?: 'none' | 'selected' | 'all'; disabled?: boolean; refuse?: boolean; options?: StatusOption<any>[]; width?: number } = {}) {
    const model = ref<Answer | null>(props.initial ?? null);
    const events: string[] = [];
    const screen = render(() => h('div', { style: `width: ${props.width ?? 340}px; font-family: Metropolis` }, [
        h('button', 'Vorige'),
        h(STStatusPicker<Answer>, {
            'options': props.options ?? options,
            'label': 'Kom je?',
            'size': props.size,
            'labels': props.labels,
            'disabled': props.disabled,
            'modelValue': model.value,
            'onUpdate:modelValue': (value: Answer | null) => {
                events.push('update ' + value);
                if (!props.refuse) {
                    model.value = value;
                }
            },
            'onChoose': (value: Answer) => events.push('choose ' + value),
        }),
    ]));
    const radio = (name: string) => screen.getByRole('radio', { name, exact: true });
    return { screen, model, events, radio };
}

test('is a named radio group without a choice', () => {
    const { screen, radio } = renderPicker();
    expect(screen.getByRole('radiogroup', { name: 'Kom je?' }).query()).not.toBeNull();
    for (const { label } of options) {
        expect((radio(label).element() as HTMLInputElement).checked).toBe(false);
    }
    expect(screen.container.querySelector('[data-selected]')).toBeNull();
});

test('a click updates the model before it emits choose, and a second click only emits choose', async () => {
    const { events, radio } = renderPicker();
    await radio('Ik kom niet').click();
    expect(events).toEqual(['update absent', 'choose absent']);
    await expect.element(radio('Ik kom niet')).toBeChecked();

    await radio('Ik kom niet').click();
    expect(events).toEqual(['update absent', 'choose absent', 'choose absent']);
});

test('is one tab stop: the arrow keys only update the model, and the space bar emits choose', async () => {
    const { screen, events, radio } = renderPicker({ initial: 'present' });
    screen.container.querySelector('button')!.focus();
    await userEvent.keyboard('[Tab]');
    await expect.element(radio('Ik kom')).toHaveFocus();
    expect(getComputedStyle(radio('Ik kom').element().parentElement!).outlineStyle).toBe('solid');

    await userEvent.keyboard('[ArrowRight]');
    await userEvent.keyboard('[ArrowRight]');
    expect(events).toEqual(['update maybe', 'update absent']);
    await expect.element(radio('Ik kom niet')).toHaveFocus();

    await userEvent.keyboard('[Space]');
    expect(events).toEqual(['update maybe', 'update absent', 'choose absent']);
});

test('the space bar chooses the first option without a choice yet', async () => {
    const { screen, events } = renderPicker();
    screen.container.querySelector('button')!.focus();
    await userEvent.keyboard('[Tab][Space]');
    expect(events).toEqual(['update present', 'choose present']);
});

test('keeps the choice when the parent does not accept the change', async () => {
    const { radio } = renderPicker({ initial: 'present', refuse: true });
    await radio('Misschien').click();
    await vi.waitFor(() => expect((radio('Ik kom').element() as HTMLInputElement).checked).toBe(true));
    expect((radio('Misschien').element() as HTMLInputElement).checked).toBe(false);
});

test('does nothing when disabled', () => {
    const { events, radio } = renderPicker({ disabled: true });
    const input = radio('Ik kom').element() as HTMLInputElement;
    expect(input.disabled).toBe(true);
    input.click();
    expect(events).toEqual([]);
});

test('small only shows icons of 44 px, which keep their name', () => {
    const { screen, radio } = renderPicker({ size: 'small' });
    expect(screen.container.querySelector('.text')).toBeNull();
    const field = radio('Misschien').element().parentElement!;
    expect(field.title).toBe('Misschien');
    expect(field.getBoundingClientRect().width).toBe(44);
    expect(field.getBoundingClientRect().height).toBe(44);
});

test('small shows the text of every option, or only of the choice when there is little room', async () => {
    const texts = (container: Element) => [...container.querySelectorAll('.text')].map(text => text.textContent);
    const all = renderPicker({ size: 'small', labels: 'all' });
    expect(texts(all.screen.container)).toEqual(['Ik kom', 'Misschien', 'Ik kom niet']);
    await all.screen.unmount();

    const { screen, radio } = renderPicker({ size: 'small', labels: 'selected' });
    expect(texts(screen.container)).toEqual(['Ik kom']);
    await radio('Misschien').click({ force: true });
    expect(texts(screen.container)).toEqual(['Misschien']);
    expect(radio('Ik kom niet').element().parentElement!.getBoundingClientRect().width).toBe(44);
});

test('only the chosen field has a color once there is a choice', async () => {
    const { model, radio } = renderPicker();
    const field = (name: string) => radio(name).element().parentElement!;
    const style = (name: string) => {
        const { backgroundColor } = getComputedStyle(field(name));
        return { backgroundColor, icon: getComputedStyle(field(name).querySelector('.symbol')!).color };
    };
    // Skips the transitions
    for (const { label } of options) {
        field(label).style.transition = 'none';
        field(label).querySelector<HTMLElement>('.symbol')!.style.transition = 'none';
    }
    const before = options.map(({ label }) => style(label));
    expect(new Set(before.map(({ backgroundColor }) => backgroundColor)).size).toBe(1);
    expect(new Set(before.map(({ icon }) => icon)).size).toBe(3);

    model.value = 'present';
    await expect.poll(() => field('Ik kom').hasAttribute('data-selected')).toBe(true);
    expect(style('Ik kom').icon).toBe(before[0].icon);
    expect(style('Ik kom').backgroundColor).not.toBe(before[0].backgroundColor);
    expect(style('Misschien')).toEqual(style('Ik kom niet'));
    expect(style('Misschien').backgroundColor).toBe(before[1].backgroundColor);
});

const results: StatusOption[] = [
    { value: 'present', label: 'Aanwezig', icon: 'success', variant: 'success' },
    { value: 'excused', label: 'Verontschuldigd', icon: 'declined' },
    { value: 'absent', label: 'Afwezig', icon: 'canceled', variant: 'error' },
];

test.each([['answers', options], ['results', results]] as const)('fits the %s next to each other on a phone of 320 px', async (_, list) => {
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(320, 800);
        // 20 px on both sides
        const { screen } = renderPicker({ options: [...list], width: 280 });
        await document.fonts.load('600 13px Metropolis');
        await document.fonts.ready;
        const picker = screen.container.querySelector('.st-status-picker')!;
        const fields = [...picker.querySelectorAll('.option')];
        expect(picker.scrollWidth).toBeLessThanOrEqual(280);
        expect(new Set(fields.map(field => field.getBoundingClientRect().top)).size).toBe(1);
        for (const field of fields) {
            const text = field.querySelector('.text')!.getBoundingClientRect();
            expect(text.width).toBeLessThanOrEqual(field.clientWidth);
            // On one line
            expect(text.height).toBeLessThan(20);
        }
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});
