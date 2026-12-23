import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';

import { ContextMenu, ContextMenuItem } from './ContextMenu';
import GeneralContextMenuView from './GeneralContextMenuView.vue';

test('only shows a thumbnail in an item with an image', () => {
    const src = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E';
    const menu = new ContextMenu([[
        new ContextMenuItem({ name: 'Stripe', description: 'Meest gebruikt', image: src }),
        new ContextMenuItem({ name: 'Bewerken', icon: 'edit' }),
    ]]);
    const { container } = render(GeneralContextMenuView, {
        props: { menu },
        global: {
            provide: { reactive_navigation_pop: vi.fn() },
            config: { globalProperties: { $isMobile: false, STAMHOOFD } as any },
            directives: { tooltip: {} },
        },
    });
    const [withImage, withoutImage] = container.querySelectorAll('[data-testid="context-menu-item"]');

    expect(withImage!.querySelector('img')?.getAttribute('src')).toBe(src);
    expect(withImage!.textContent).toContain('Meest gebruikt');
    expect(withoutImage!.querySelector('img')).toBeNull();
    expect(withoutImage!.querySelector('.icon.edit')).not.toBeNull();
});
