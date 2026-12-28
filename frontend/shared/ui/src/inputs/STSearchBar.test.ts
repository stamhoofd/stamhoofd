import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STButton from '../actions/STButton.vue';
import STFilterButton from '../actions/STFilterButton.vue';
import STSearchBar from './STSearchBar.vue';

test('updates the model while typing and only blurs on submit', async () => {
    const query = ref('');
    const screen = render(() => h(STSearchBar, {
        'modelValue': query.value,
        'onUpdate:modelValue': (value: string) => {
            query.value = value;
        },
    }));

    const input = screen.getByTestId('search-input');
    await input.fill('kapoenen');
    expect(query.value).toBe('kapoenen');

    const element = input.element() as HTMLInputElement;
    element.focus();
    element.form!.requestSubmit();
    expect(document.activeElement).not.toBe(element);
});

test('shows buttons next to the search field', () => {
    const screen = render(STSearchBar, {
        slots: { default: () => h(STFilterButton, { active: true }) },
    });

    expect(screen.container.querySelector('.input-with-buttons > div:last-child .st-filter-button')).not.toBeNull();
    expect(screen.getByTestId('filter-active').query()).not.toBeNull();
});

test.each([false, true])('keeps the normal gap for mixed search actions (link: %s)', (link) => {
    const screen = render(STSearchBar, {
        slots: {
            default: () => [
                h(STFilterButton),
                h(STFilterButton, { label: 'Weergave', icon: 'sliders' }),
                h(STButton, { variant: 'icon', icon: 'add', label: 'Toevoegen', href: link ? '/add' : undefined }),
            ],
        },
    });
    const display = screen.getByRole('button', { name: 'Weergave' }).element();
    const add = screen.getByRole(link ? 'link' : 'button', { name: 'Toevoegen' }).element();
    expect(add.getBoundingClientRect().left - display.getBoundingClientRect().right).toBeCloseTo(20);
});

test('hides the active dot when no filter is applied', () => {
    const screen = render(STFilterButton);
    expect(screen.getByTestId('filter-active').query()).toBeNull();
});

test('uses a translated default placeholder that the placeholder prop replaces', () => {
    const screen = render(STSearchBar);
    const input = screen.container.querySelector('input')!;
    expect(input.placeholder).toBe('Zoeken');
    expect(input.getAttribute('aria-label')).toBe('Zoeken');

    const custom = render(STSearchBar, { props: { placeholder: 'Zoek een lid' } });
    expect(custom.container.querySelector('input')!.placeholder).toBe('Zoek een lid');
});

test('labels the filter button, also when its text is hidden on small screens', () => {
    const screen = render(STFilterButton);
    expect(screen.container.querySelector('button')?.getAttribute('aria-label')).toBe('Filter');
});

test('searches while the keyboard of a phone still composes the word', async () => {
    const onUpdate = vi.fn();
    const { container } = render(STSearchBar, { props: { 'modelValue': '', 'onUpdate:modelValue': onUpdate } });
    const input = container.querySelector('input')!;

    input.dispatchEvent(new CompositionEvent('compositionstart'));
    input.value = 'Voetbal';
    input.dispatchEvent(new InputEvent('input', { isComposing: true }));

    expect(onUpdate).toHaveBeenCalledExactlyOnceWith('Voetbal');
});
