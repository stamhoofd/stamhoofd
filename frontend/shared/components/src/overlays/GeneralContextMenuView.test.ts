import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';

import { ContextMenu, ContextMenuItem } from './ContextMenu';
import GeneralContextMenuView from './GeneralContextMenuView.vue';

function renderMenu(menu: ContextMenu) {
    return render(GeneralContextMenuView, {
        props: { menu },
        global: {
            provide: { reactive_navigation_pop: vi.fn() },
            config: { globalProperties: { $isMobile: false, STAMHOOFD } as any },
            directives: { tooltip: {} },
        },
    });
}

test('only shows a thumbnail in an item with an image', () => {
    const src = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E';
    const menu = new ContextMenu([[
        new ContextMenuItem({ name: 'Stripe', description: 'Meest gebruikt', image: src }),
        new ContextMenuItem({ name: 'Bewerken', icon: 'edit' }),
    ]]);
    const { container } = renderMenu(menu);
    const [withImage, withoutImage] = container.querySelectorAll('[data-testid="context-menu-item"]');

    expect(withImage!.querySelector('img')?.getAttribute('src')).toBe(src);
    expect(withImage!.textContent).toContain('Meest gebruikt');
    expect(withoutImage!.querySelector('img')).toBeNull();
    expect(withoutImage!.querySelector('.icon.edit')).not.toBeNull();
});

test('shows the initials of an item before its name', () => {
    const menu = new ContextMenu([[new ContextMenuItem({ name: 'Kapoenen', visual: { initials: { letters: 'KA', color: '#006622' } } })]]);
    const { container } = renderMenu(menu);

    expect(container.querySelector('[data-testid="context-menu-item"] .left .initials')?.getAttribute('data-initials')).toBe('KA');
});
