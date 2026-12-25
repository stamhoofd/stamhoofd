import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, nextTick, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STButton from '../actions/STButton.vue';
import STBackButton from './STBackButton.vue';
import STNavigationBar from './STNavigationBar.vue';

/** What the left or right side of the bar contains: `group(...)` for a group, and otherwise the icon or text of a button. */
function describeSide(container: Element, side: 'left' | 'right') {
    const name = (element: Element) => ['arrow-back', 'edit', 'email', 'more', 'success', 'trash', 'close'].find(icon => element.classList.contains(icon)) ?? element.textContent?.trim();
    return [...container.querySelector(`.st-navigation-bar .${side}`)!.children].map((child) => {
        if (child.classList.contains('st-navigation-bar-button-group')) {
            return `group(${[...child.children].map(name).join(', ')})`;
        }
        return name(child);
    });
}

function renderBar() {
    return render(STNavigationBar, {
        props: { title: 'Leden' },
        slots: {
            left: () => [
                h(STBackButton),
                h('button', { class: 'button icon navigation email', type: 'button' }),
            ],
            right: () => [
                h('button', { class: 'button navigation', type: 'button' }, 'Selecteren'),
                h('button', { class: 'button icon navigation edit', type: 'button' }),
                h('a', { class: ['button', 'icon', 'navigation', 'email'], href: '#mail' }),
                h(STButton, { variant: 'icon', icon: 'more', label: 'Meer' }),
                h('button', { class: 'button icon navigation highlight success', type: 'button' }),
                h('button', { class: 'button icon navigation trash', type: 'button' }),
            ],
        },
    });
}

test('groups icon buttons next to each other on iOS, and leaves text, back and filled buttons apart', () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const { container } = renderBar();

    expect(describeSide(container, 'right')).toEqual(['Selecteren', 'group(edit, email, more)', 'success', 'group(trash)']);
    expect(describeSide(container, 'left')).toEqual(['arrow-back', 'group(email)']);
});

test('keeps the close button apart from the icon buttons next to it on iOS', () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const { container } = render(STNavigationBar, {
        props: { title: 'Leden' },
        slots: {
            left: () => [
                h(STButton, { variant: 'icon', icon: 'close', label: 'Sluiten' }),
                h('button', { class: 'button icon email', type: 'button' }),
            ],
            right: () => [
                h('button', { class: 'button icon edit', type: 'button' }),
                h('button', { class: 'button icon trash', type: 'button' }),
                h('button', { class: 'button icon close', type: 'button' }),
            ],
        },
    });

    expect(describeSide(container, 'left')).toEqual(['group(close)', 'group(email)']);
    expect(describeSide(container, 'right')).toEqual(['group(edit, trash)', 'group(close)']);
});

test('keeps a wrapped close button apart on iOS', () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const Wrapper = defineComponent({
        setup: (_, { slots }) => () => h('div', { class: 'wrapper' }, slots.default?.()),
    });
    const { container } = render(STNavigationBar, {
        props: { title: 'Leden' },
        slots: {
            right: () => [
                h('button', { class: 'button icon edit', type: 'button' }),
                h(Wrapper, null, { default: () => [h('button', { class: 'button icon close', type: 'button' })] }),
            ],
        },
    });

    const groups = [...container.querySelectorAll('.st-navigation-bar .right > .st-navigation-bar-button-group')];
    expect(groups.map(group => group.querySelectorAll('.button').length)).toEqual([1, 1]);
    expect(groups[1].querySelector('.wrapper > .close')).not.toBeNull();
});

test('groups an icon button inside a wrapper on iOS, and leaves a wrapped filled button apart', () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const Wrapper = defineComponent({
        setup: (_, { slots }) => () => h('div', { class: 'wrapper' }, slots.default?.()),
    });
    const { container } = render(STNavigationBar, {
        props: { title: 'Vragenlijst' },
        slots: {
            right: () => [
                h('button', { class: 'button icon navigation edit', type: 'button' }),
                h(Wrapper, null, { default: () => [h('button', { class: 'button icon trash', type: 'button' })] }),
                h(Wrapper, null, { default: () => [h('button', { class: 'button icon navigation highlight success', type: 'button' })] }),
            ],
        },
    });

    const right = container.querySelector('.st-navigation-bar .right')!;
    expect([...right.children].map(child => child.className)).toEqual(['st-navigation-bar-button-group', 'wrapper']);
    expect(right.querySelector('.st-navigation-bar-button-group > .wrapper > .trash')).not.toBeNull();
    expect(right.querySelector('.st-navigation-bar-button-group > .edit')).not.toBeNull();
    expect(right.querySelector(':scope > .wrapper > .success')).not.toBeNull();
});

test('regroups when a wrapped button becomes filled, and leaves a wrapper apart when its slot needs properties', async () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const filled = ref(false);
    const Wrapper = defineComponent({
        setup: (_, { slots }) => () => h('div', { class: 'wrapper' }, slots.default?.({ icon: 'trash' })),
    });
    const { container } = render(STNavigationBar, {
        props: { title: 'Vragenlijst' },
        slots: {
            right: () => [
                h(Wrapper, null, { default: () => [h('button', { class: ['button icon edit', { highlight: filled.value }], type: 'button' })] }),
                h(Wrapper, null, { default: ({ icon }: { icon: string }) => [h('button', { class: ['button icon', icon], type: 'button' })] }),
            ],
        },
    });

    const right = container.querySelector('.st-navigation-bar .right')!;
    expect([...right.children].map(child => child.className)).toEqual(['st-navigation-bar-button-group', 'wrapper']);
    expect(right.querySelector(':scope > .wrapper > .trash')).not.toBeNull();

    filled.value = true;
    await nextTick();
    expect([...right.children].map(child => child.className)).toEqual(['wrapper', 'wrapper']);
});

test.each(['web', 'android'] as const)('does not group buttons on %s', (platform) => {
    setTestDevice({ platform, phone: true });
    const { container } = renderBar();

    expect(container.querySelector('.st-navigation-bar-button-group')).toBeNull();
    expect(container.querySelectorAll('.st-navigation-bar .right > :is(button, a)').length).toBe(6);
});

test.each([
    { platform: 'android', width: 400, side: 'left' },
    { platform: 'web', width: 400, side: 'left' },
    { platform: 'web', width: 1200, side: 'right' },
    { platform: 'iOS', width: 400, side: 'right' },
] as const)('has the close button on the $side in a window of $width px on $platform', ({ platform, width, side }) => {
    setTestDevice({ platform, phone: platform !== 'web', width });
    const { container } = render(STNavigationBar, {
        props: { title: 'Leden' },
        global: { provide: { reactive_navigation_can_dismiss: ref(true), reactive_navigation_dismiss: vi.fn() } },
    });
    expect(container.querySelector(`.st-navigation-bar .${side} .button.icon.close`)).not.toBeNull();
    expect(container.querySelectorAll('.button.icon.close')).toHaveLength(1);
});

test.each([
    { name: 'first', canPop: false, close: 1 },
    { name: 'second', canPop: true, close: 0 },
])('the $name step of a flow has $close close button(s), on the left on iOS too', ({ canPop, close }) => {
    setTestDevice({ platform: 'iOS', phone: true });
    const { container } = render(STNavigationBar, {
        props: { title: 'Jouw gegevens', step: true },
        global: { provide: { reactive_navigation_can_dismiss: ref(true), reactive_navigation_dismiss: vi.fn(), reactive_navigation_can_pop: ref(canPop), reactive_navigation_pop: vi.fn() } },
    });
    expect(container.querySelectorAll('.button.icon.close')).toHaveLength(close);
    expect(container.querySelectorAll('.st-navigation-bar .left .button.icon.close')).toHaveLength(close);
});

test.each(['iOS', 'web'] as const)('keeps the close button of the bar apart from a button that appears next to it on %s', async (platform) => {
    setTestDevice(platform === 'iOS' ? { platform, phone: true } : { platform, phone: false, width: 1200 });
    const show = ref(false);
    const edit = vi.fn();
    const dismiss = vi.fn().mockResolvedValue(undefined);
    // Compiled, so both buttons get the keys the compiler gives a v-if: the same key in the slot and in the bar
    const View = defineComponent({
        components: { STNavigationBar },
        setup: () => ({ show, edit }),
        template: `
            <STNavigationBar title="Leden">
                <template #right>
                    <button v-if="show" class="button icon navigation edit" type="button" :title="'Bewerken'" @click="edit()" />
                </template>
            </STNavigationBar>`,
    });
    const { container } = render(View, {
        global: {
            provide: {
                reactive_navigation_can_dismiss: ref(true),
                reactive_navigation_dismiss: dismiss,
            },
        },
    });
    expect(describeSide(container, 'right')).toEqual([platform === 'iOS' ? 'group(close)' : 'close']);
    const close = container.querySelector('.button.icon.close')!;

    show.value = true;
    await nextTick();

    expect(describeSide(container, 'right')).toEqual(platform === 'iOS' ? ['group(edit)', 'group(close)'] : ['edit', 'close']);
    // The close button is still the same element, not reused for the new button
    expect(container.querySelector('.button.icon.close')).toBe(close);
    (container.querySelector('.button.icon.edit') as HTMLElement).click();
    expect(edit).toHaveBeenCalledOnce();
    expect(dismiss).not.toHaveBeenCalled();
});
