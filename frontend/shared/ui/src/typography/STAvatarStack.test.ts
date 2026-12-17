import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { kapoenen, welpen } from '../../tests/sampleImages.ts';
import STAvatar from './STAvatar.vue';
import STAvatarStack from './STAvatarStack.vue';

type AvatarProps = InstanceType<typeof STAvatar>['$props'];

function renderStack(avatars: AvatarProps[], size?: 'small' | 'medium') {
    return render(() => h(STAvatarStack, { size }, () => avatars.map(props => h(STAvatar, props))));
}

function rects(container: HTMLElement) {
    return [...container.querySelectorAll('.st-avatar')].map(avatar => avatar.getBoundingClientRect());
}

test('sets the size of every avatar', () => {
    const { container } = renderStack([{ src: kapoenen }, { icon: 'clock' }], 'small');

    expect(rects(container).map(rect => rect.width)).toEqual([14, 14]);
});

test('uses its size over the size of an avatar, and medium by default', () => {
    const small = renderStack([{ src: kapoenen, size: 'medium' }, { icon: 'clock', size: 'medium' }], 'small');
    expect(rects(small.container).map(rect => rect.width)).toEqual([14, 14]);

    const medium = renderStack([{ src: kapoenen }, { icon: 'clock' }]);
    expect(rects(medium.container).map(rect => rect.width)).toEqual([16, 16]);
});

test('lets an image partly cover the image before it, with a ring in the background color', () => {
    const { container } = renderStack([{ src: kapoenen }, { src: welpen }], 'small');
    container.style.setProperty('--color-background', 'rgb(255, 255, 255)');
    const [first, second] = rects(container);
    const avatars = container.querySelectorAll('.st-avatar');

    expect(second.left).toBe(first.right - 1);
    expect(getComputedStyle(avatars[0]).boxShadow).toBe('none');
    expect(getComputedStyle(avatars[1]).boxShadow).toBe('rgb(255, 255, 255) 0px 0px 0px 1.5px');
});

test('keeps icons apart without a ring', () => {
    const { container } = renderStack([{ icon: 'new', variant: 'primary' }, { icon: 'clock', variant: 'secondary' }]);
    const [first, second] = rects(container);

    expect(second.left).toBe(first.right + 2);
    expect(getComputedStyle(container.querySelectorAll('.st-avatar')[1]).boxShadow).toBe('none');
});

test('keeps an image apart from an icon before it, without a ring', () => {
    const { container } = renderStack([{ icon: 'clock' }, { src: welpen }]);
    const [first, second] = rects(container);

    expect(second.left).toBe(first.right + 2);
    expect(getComputedStyle(container.querySelectorAll('.st-avatar')[1]).boxShadow).toBe('none');
});

test('overlaps the images around a value without an icon or image', () => {
    const { container } = renderStack([{ src: kapoenen }, {}, { src: welpen }]);
    const [first, second] = rects(container);

    expect(second.left).toBe(first.right - 1);
    expect(getComputedStyle(container.querySelectorAll('.st-avatar')[1]).boxShadow).not.toBe('none');
});

test('skips values without an icon or image', () => {
    const { container } = renderStack([{ src: kapoenen }, {}, { src: welpen }]);

    expect(container.querySelectorAll('.st-avatar')).toHaveLength(2);
});

test('takes no space when no value has an icon or image', () => {
    const { container } = renderStack([{}, {}]);

    expect(getComputedStyle(container.querySelector('.st-avatar-stack')!).display).toBe('none');
});
