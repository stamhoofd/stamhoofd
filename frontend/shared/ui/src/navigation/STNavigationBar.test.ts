import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STButton from '../actions/STButton.vue';
import STNavigationBar from './STNavigationBar.vue';

function renderBar() {
    return render(STNavigationBar, {
        props: { title: 'Leden' },
        slots: {
            right: () => [
                h('button', { class: 'button navigation', type: 'button' }, 'Selecteren'),
                h('button', { class: 'button icon navigation edit', type: 'button' }),
                h('button', { class: ['button', 'icon', 'navigation', 'email'], type: 'button' }),
                h(STButton, { variant: 'icon', icon: 'more', label: 'Meer' }),
                h('button', { class: 'button icon navigation highlight success', type: 'button' }),
                h('button', { class: 'button icon navigation trash', type: 'button' }),
            ],
        },
    });
}

test('groups icon buttons next to each other on iOS, and leaves text and filled buttons apart', () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const screen = renderBar();
    const right = screen.container.querySelector('.st-navigation-bar .right')!;

    expect([...right.children].map(child => child.className.split(' ').filter(name => ['st-navigation-bar-button-group', 'navigation', 'highlight', 'trash'].includes(name)).join(' '))).toEqual([
        'navigation',
        'st-navigation-bar-button-group',
        'navigation highlight',
        'navigation trash',
    ]);
    const group = right.querySelector('.st-navigation-bar-button-group')!;
    expect([...group.children].map(child => child.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON']);
    expect(group.querySelector('.st-button.icon.more')).not.toBeNull();
});

test.each(['web', 'android'] as const)('does not group buttons on %s', (platform) => {
    setTestDevice({ platform, phone: true });
    const screen = renderBar();

    expect(screen.container.querySelector('.st-navigation-bar-button-group')).toBeNull();
    expect(screen.container.querySelectorAll('.st-navigation-bar .right > button').length).toBe(6);
});
