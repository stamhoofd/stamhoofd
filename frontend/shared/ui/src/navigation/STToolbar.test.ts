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

test('a delayed action still fills the width of a single-button sheet', () => {
    const screen = render({
        render: () => h('div', { class: 'sheet', style: 'width: 420px' }, [
            h(STToolbar, {}, {
                right: () => h(STButton, { availableAt: Date.now() + 2000 }, () => 'Opslaan'),
            }),
        ]),
    }, { global: { stubs: { transition: false } } });
    const row = screen.container.querySelector<HTMLElement>('.st-toolbar > div > div:last-child')!;
    const button = row.querySelector('button')!;
    expect(button.offsetWidth).toBe(row.clientWidth);
});
