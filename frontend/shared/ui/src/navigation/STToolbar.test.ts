import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { createCommentVNode, Fragment, h } from 'vue';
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

const twoButtons = {
    right: () => [
        h('button', { type: 'button', class: 'button secundary' }, 'Annuleren'),
        h('button', { type: 'button', class: 'button primary' }, 'Opslaan'),
    ],
};

test('does not float on the web', () => {
    const screen = render(STToolbar, { slots: twoButtons });
    expect(screen.container.querySelector('.st-toolbar.floating')).toBeNull();
    expect(screen.container.querySelector('.st-toolbar-secondary')).toBeNull();
});

test.each(['iOS', 'android'] as const)('floats on %s, with the last button apart from the others', (platform) => {
    setTestDevice({ platform, phone: true });
    const screen = render(STToolbar, { slots: twoButtons });
    expect(screen.container.querySelector('.st-toolbar.floating')).not.toBeNull();

    const secondary = screen.container.querySelector('.st-toolbar-secondary')!;
    expect(secondary.textContent).toBe('Annuleren');
    expect(secondary.nextElementSibling?.textContent).toBe('Opslaan');
});

test('a single floating button has no group before it', () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const screen = render(STToolbar, { slots });
    expect(screen.container.querySelector('.st-toolbar-secondary')).toBeNull();
    expect(screen.getByRole('button', { name: 'Opslaan' }).element()).toBeTruthy();
});

test('finds the buttons inside the fragments of v-for and skips the comments of v-if', () => {
    setTestDevice({ platform: 'android', phone: true });
    const screen = render(STToolbar, {
        slots: {
            right: () => [
                h(Fragment, [
                    h('button', { type: 'button', class: 'button secundary' }, 'Annuleren'),
                    h('button', { type: 'button', class: 'button secundary' }, 'Concept'),
                ]),
                h('button', { type: 'button', class: 'button primary' }, 'Opslaan'),
                createCommentVNode('v-if'),
            ],
        },
    });
    const secondary = screen.container.querySelector('.st-toolbar-secondary')!;
    expect(secondary.textContent).toBe('AnnulerenConcept');
    expect(secondary.nextElementSibling?.textContent).toBe('Opslaan');
});
