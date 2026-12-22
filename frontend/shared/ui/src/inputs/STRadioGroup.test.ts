import { expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STRadio from './STRadio.vue';
import STRadioGroup from './STRadioGroup.vue';

function renderGroup(names: (string | undefined)[] = []) {
    const selected = ref('male');
    const options = [['male', 'Man'], ['female', 'Vrouw'], ['other', 'Andere']];
    const group = () => h(STRadioGroup, { label: 'Geslacht' }, () => options.map(([value, label], index) => h(STRadio<string>, {
        value,
        'name': names[index],
        'modelValue': selected.value,
        'onUpdate:modelValue': (value: string | undefined) => {
            selected.value = value!;
        },
    }, () => label)));
    const screen = render(() => h('div', [h('button', 'Vorige'), group(), group()]));
    return { screen, selected };
}

test('names the question and gives its radios one name that differs per group', () => {
    const { screen } = renderGroup();
    const groups = screen.getByRole('radiogroup', { name: 'Geslacht' }).elements();
    expect(groups).toHaveLength(2);

    const names = groups.map(group => [...group.querySelectorAll('input')].map(input => input.name));
    expect(names[0][0]).not.toBe('');
    expect(names[0]).toEqual([names[0][0], names[0][0], names[0][0]]);
    expect(names[1][0]).not.toBe(names[0][0]);
});

test('keeps the name a radio brings itself', () => {
    const { screen } = renderGroup(['sex', 'sex', 'sex']);
    expect(screen.container.querySelectorAll('input[name="sex"]')).toHaveLength(6);
});

test('is only announced as a radiogroup when it has a name', () => {
    const screen = render(() => h(STRadioGroup, () => h(STRadio<string>, { value: 'male' }, () => 'Man')));
    expect(screen.getByRole('radiogroup').query()).toBeNull();
    expect(screen.container.querySelector('.st-radio-group input')!.getAttribute('name')).not.toBe('');
});

test('keeps the selection when the parent refuses a change', async () => {
    const screen = render(() => h(STRadioGroup, { label: 'Geslacht' }, () => [['male', 'Man'], ['female', 'Vrouw']].map(([value, label]) =>
        h(STRadio<string>, { value, 'modelValue': 'male', 'onUpdate:modelValue': () => {} }, () => label))));
    const radio = (name: string) => screen.getByRole('radio', { name }).element() as HTMLInputElement;

    radio('Vrouw').click();
    await expect.poll(() => radio('Vrouw').checked).toBe(false);
    await expect.poll(() => radio('Man').checked).toBe(true);
});

test('is one tab stop and moves the selection with the arrow keys', async () => {
    const { screen, selected } = renderGroup();
    const first = screen.getByRole('radiogroup').first().element();

    screen.container.querySelector('button')!.focus();
    await userEvent.keyboard('[Tab]');
    expect(document.activeElement).toBe(first.querySelector('input'));

    await userEvent.keyboard('[ArrowRight]');
    expect(selected.value).toBe('female');
    await userEvent.keyboard('[ArrowLeft][ArrowLeft]');
    expect(selected.value).toBe('other');

    await userEvent.keyboard('[Tab]');
    expect(first.contains(document.activeElement)).toBe(false);
});

// Uses the default viewport of the browser tests (414 px): resizing it makes pointer actions in other test files hang
test('stacks the radios on a phone', () => {
    expect(window.innerWidth).toBeLessThanOrEqual(550);
    const { screen } = renderGroup();
    const [man, woman] = ['Man', 'Vrouw'].map(text => screen.getByText(text).first().element().getBoundingClientRect());
    expect(woman.top).toBeGreaterThanOrEqual(man.bottom);
    expect(woman.left).toBe(man.left);
});
