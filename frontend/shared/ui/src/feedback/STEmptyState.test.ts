import '@stamhoofd/scss/components/icons.scss';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STButton from '../actions/STButton.vue';
import STEmptyState from './STEmptyState.vue';

test('shows the icon, title and description', async () => {
    const screen = render(STEmptyState, { props: { icon: 'basket', title: 'Nog geen artikels', description: 'Voeg artikels toe aan deze bestelling.' } });
    await expect.element(screen.getByRole('heading', { name: 'Nog geen artikels' })).toBeVisible();
    expect(screen.container.querySelector('.st-empty-state-description')?.textContent?.trim()).toBe('Voeg artikels toe aan deze bestelling.');
    // Decorative: the title says the same
    expect(screen.container.querySelector('.icon.basket')?.getAttribute('aria-hidden')).toBe('true');
});

test('leaves out the description and the actions when they are empty', () => {
    const screen = render(STEmptyState, { props: { icon: 'basket', title: 'Nog geen artikels' } });
    expect(screen.container.querySelector('.st-empty-state-description')).toBeNull();
    expect(screen.container.querySelector('.st-empty-state-actions')).toBeNull();
});

test('offers the action of the actions slot', async () => {
    const onClick = vi.fn();
    const screen = render(STEmptyState, {
        props: { icon: 'basket', title: 'Nog geen artikels' },
        slots: { actions: () => h(STButton, { variant: 'text', icon: 'add', onClick }, () => 'Artikel toevoegen') },
    });
    await screen.getByRole('button', { name: 'Artikel toevoegen' }).click();
    expect(onClick).toHaveBeenCalledTimes(1);
});
