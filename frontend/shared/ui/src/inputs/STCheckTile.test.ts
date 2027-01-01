import { expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import { welpen } from '../../tests/sampleImages.ts';
import STThumbnail from '../typography/STThumbnail.vue';
import STCheckTile from './STCheckTile.vue';

type State = { loading?: boolean; loadingLabel?: string; error?: string };

function renderTile(props: State = {}, thumbnail: { src?: string; initials?: string } = { src: welpen }) {
    const checked = ref(false);
    const extra = ref<State>(props);
    const screen = render(() => h('div', { style: 'width: 84px' }, h(STCheckTile, {
        'title': 'Amira',
        'description': 'Benali',
        ...extra.value,
        'modelValue': checked.value,
        'onUpdate:modelValue': (value: boolean) => {
            checked.value = value;
        },
    }, () => h(STThumbnail, { ...thumbnail, variant: 'success', size: 'large', radius: 'circle' }))));
    return { screen, checked, extra, tile: screen.getByRole('checkbox', { name: 'Amira Benali', exact: true }) };
}

test('toggles with a click and the keyboard', async () => {
    const { checked, tile } = renderTile();
    await expect.element(tile).not.toBeChecked();

    await tile.click();
    expect(checked.value).toBe(true);
    await expect.element(tile).toBeChecked();

    (tile.element() as HTMLElement).focus();
    await userEvent.keyboard('[Space]');
    expect(checked.value).toBe(false);
});

test('shows a ring and a check only when checked, and a gray photo of 64 px otherwise', async () => {
    const { screen, checked, tile } = renderTile();
    const photo = tile.element().querySelector('.photo')!;
    const picture = tile.element().querySelector('.picture')!;
    expect(photo.getBoundingClientRect().width).toBe(64);
    expect(screen.container.querySelector('.st-thumbnail')!.getBoundingClientRect().width).toBe(64);
    expect(getComputedStyle(photo).boxShadow).toBe('none');
    expect(getComputedStyle(picture).filter).toBe('grayscale(1)');
    expect(tile.element().querySelector('.badge')).toBeNull();

    checked.value = true;
    await expect.poll(() => tile.element().querySelector('.badge .icon.success')).not.toBeNull();
    await expect.poll(() => getComputedStyle(photo).boxShadow).not.toBe('none');
    await expect.poll(() => getComputedStyle(picture).filter).toBe('none');
});

test('keeps initials readable while they are gray', () => {
    const { tile } = renderTile({}, { initials: 'AB' });
    expect(getComputedStyle(tile.element().querySelector('.picture')!).opacity).toBe('1');
});

test('describes that it is loading or not saved without changing its name, and can still be pressed', async () => {
    const { checked, extra, tile } = renderTile({ loading: true, loadingLabel: 'Bezig met opslaan' });
    await expect.element(tile).toHaveAttribute('aria-busy', 'true');
    await expect.element(tile).toHaveAccessibleDescription('Bezig met opslaan');
    expect(tile.element().querySelector('.spinner-container')).not.toBeNull();
    await tile.click();
    expect(checked.value).toBe(true);

    extra.value = { error: 'Nog niet opgeslagen' };
    await expect.element(tile).toHaveAccessibleDescription('Nog niet opgeslagen');
    await expect.element(tile).not.toHaveAttribute('aria-busy');
    await expect.element(tile).toHaveAttribute('title', 'Nog niet opgeslagen');
    expect(tile.element().querySelector('.badge .icon.error')).not.toBeNull();
    expect(tile.element().querySelector('.badge .icon.success')).toBeNull();

    extra.value = {};
    await expect.poll(() => tile.element().querySelector('.badge .icon.success')).not.toBeNull();
    expect(tile.element().hasAttribute('aria-describedby')).toBe(false);
});

test('a long name does not make the tile wider', () => {
    const { container } = render(() => h('div', { style: 'width: 84px' }, h(STCheckTile, { title: 'Maximiliaan-Alexander', description: 'Vandenberghe-Vandenbroecke' })));
    expect(container.firstElementChild!.scrollWidth).toBe(84);
});
