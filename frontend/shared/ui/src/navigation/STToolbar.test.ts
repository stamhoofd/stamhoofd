import STButton from '#actions/STButton.vue';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STToolbar from './STToolbar.vue';

const slots = { right: () => h('button', { type: 'button', class: 'button primary' }, 'Opslaan') };

test('uses the phone layout on phones', () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const screen = render(STToolbar, { slots });
    expect(screen.container.querySelector('.st-toolbar.phone')).not.toBeNull();
});

test('uses the default layout on other devices', () => {
    const screen = render(STToolbar, { slots });
    expect(screen.container.querySelector('.st-toolbar')).not.toBeNull();
    expect(screen.container.querySelector('.st-toolbar.phone')).toBeNull();
});

test('a delayed action still fills the width of a single-button sheet', async () => {
    const screen = render({
        render: () => h('div', { class: 'sheet', style: 'width: 420px' }, [
            h(STToolbar, {}, {
                right: () => h(STButton, { availableAt: Date.now() + 2000 }, () => 'Opslaan'),
            }),
        ]),
    }, { global: { stubs: { transition: false } } });
    const row = screen.container.querySelector<HTMLElement>('.st-toolbar > div > div:last-child')!;
    const button = row.querySelector('button')!;
    // The toolbar only stretches its button once it knows the left slot is empty
    await expect.poll(() => screen.container.querySelector('.has-left')).toBeNull();
    expect(row.clientWidth).toBeGreaterThan(300);
    expect(button.offsetWidth).toBe(row.clientWidth);
});

test('a delayed text button keeps its own width, like a text button without a delay', async () => {
    const screen = render({
        render: () => h('div', { class: 'sheet', style: 'width: 420px' }, [
            h(STToolbar, {}, {
                right: () => h(STButton, { variant: 'text', availableAt: Date.now() + 2000 }, () => 'Opslaan'),
            }),
        ]),
    }, { global: { stubs: { transition: false } } });
    const row = screen.container.querySelector<HTMLElement>('.st-toolbar > div > div:last-child')!;
    await expect.poll(() => screen.container.querySelector('.has-left')).toBeNull();
    expect(row.querySelector('button')!.offsetWidth).toBeLessThan(row.clientWidth / 2);
});

test('does not stretch a delayed action deeper in the toolbar', async () => {
    const screen = render({
        render: () => h('div', { class: 'sheet', style: 'width: 420px' }, [
            h(STToolbar, {}, {
                right: () => h('div', { style: 'display: flex; width: 300px' }, [
                    h(STButton, { availableAt: Date.now() + 2000 }, () => 'Opslaan'),
                ]),
            }),
        ]),
    }, { global: { stubs: { transition: false } } });
    await expect.poll(() => screen.container.querySelector('.has-left')).toBeNull();
    expect(screen.container.querySelector('button')!.offsetWidth).toBeLessThan(300);
});
