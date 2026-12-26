import { File, Image, Resolution } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import NameWithThumbnail from './NameWithThumbnail.vue';

test('shows the picture in a circle, and otherwise the icon', () => {
    const file = new File({ id: 'photo', server: 'https://files.example.com', path: 'photo.jpg', size: 100 });
    const picture = Image.create({ source: file, resolutions: [new Resolution({ file, width: 240, height: 240 })] });
    const { container } = render(NameWithThumbnail, { props: { name: 'Lotte Peeters', icon: 'user', picture } });

    expect(container.querySelector('img')?.src).toBe('https://files.example.com/photo.jpg');
    expect(container.querySelector('.st-thumbnail')?.getAttribute('data-radius')).toBe('circle');

    const withoutPicture = render(NameWithThumbnail, { props: { name: 'Lotte Peeters', icon: 'user', picture: null } }).container;
    expect(withoutPicture.querySelector('img')).toBeNull();
    expect(withoutPicture.querySelector('.icon.user')).not.toBeNull();
    expect(withoutPicture.textContent.trim()).toBe('Lotte Peeters');
});

test('plain shows the icon without a background', () => {
    const background = (plain: boolean) => getComputedStyle(render(NameWithThumbnail, { props: { name: 'Lokaal', icon: 'bag', plain } }).container.querySelector('.st-thumbnail')!).backgroundColor;

    expect(background(true)).toBe('rgba(0, 0, 0, 0)');
    expect(background(false)).not.toBe('rgba(0, 0, 0, 0)');
});
