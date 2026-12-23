import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { ActionButton } from './ActionButtonsBox.vue';
import ActionButtonsBox from './ActionButtonsBox.vue';

function renderThumbnail(options: Pick<ActionButton, 'iconClass' | 'asideIcon'>) {
    const { container } = render(ActionButtonsBox, {
        props: { actions: [{ name: 'Actie', icon: 'receive', enabled: true, action: () => {}, ...options }] },
    });
    return container.querySelector<HTMLElement>('.st-thumbnail')!;
}

test('the badge has the color of the action, without the legacy style classes', () => {
    const thumbnail = renderThumbnail({ iconClass: 'error', asideIcon: 'trash small stroke' });
    const badge = thumbnail.querySelector('.badge .icon')!;

    expect(thumbnail.dataset.variant).toBe('error');
    expect(badge.className).toBe('icon st-icon trash');
    expect(badge.getAttribute('data-variant')).toBe('error');
});

test('a primary action keeps the dark primary color for its badge', () => {
    const badge = renderThumbnail({ iconClass: 'primary', asideIcon: 'clock small' }).querySelector('.badge .icon')!;

    expect(badge.classList).toContain('clock');
    expect(badge.getAttribute('data-variant')).toBeNull();
});

test('an action without a corner icon has no badge', () => {
    expect(renderThumbnail({}).querySelector('.badge')).toBeNull();
});
