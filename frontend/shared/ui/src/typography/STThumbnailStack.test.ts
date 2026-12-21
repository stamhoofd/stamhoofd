import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { kapoenen, welpen } from '../../tests/sampleImages.ts';
import STThumbnail from './STThumbnail.vue';
import STThumbnailStack from './STThumbnailStack.vue';

type ThumbnailProps = InstanceType<typeof STThumbnail>['$props'];

function renderStack(thumbnails: ThumbnailProps[], size?: 'small' | 'medium') {
    return render(() => h(STThumbnailStack, { size }, () => thumbnails.map(props => h(STThumbnail, props))));
}

function rects(container: HTMLElement) {
    return [...container.querySelectorAll('.st-thumbnail')].map(thumbnail => thumbnail.getBoundingClientRect());
}

test('sets the size of every thumbnail', () => {
    const { container } = renderStack([{ src: kapoenen }, { icon: 'group' }], 'small');

    expect(rects(container).map(rect => rect.width)).toEqual([14, 14]);
});

test('uses its size over the size of a thumbnail, and medium by default', () => {
    const small = renderStack([{ src: kapoenen, size: 'medium' }, { icon: 'group', size: 'medium' }], 'small');
    expect(rects(small.container).map(rect => rect.width)).toEqual([14, 14]);

    const medium = renderStack([{ src: kapoenen }, { icon: 'group' }]);
    expect(rects(medium.container).map(rect => rect.width)).toEqual([20, 20]);
});

test('lets an image partly cover the image before it, with a ring in the background color', () => {
    const { container } = renderStack([{ src: kapoenen }, { src: welpen }], 'small');
    container.style.setProperty('--color-background', 'rgb(255, 255, 255)');
    const [first, second] = rects(container);
    const thumbnails = container.querySelectorAll('.st-thumbnail');

    expect(second.left).toBe(first.right - 1);
    expect(getComputedStyle(thumbnails[0]).boxShadow).toBe('none');
    expect(getComputedStyle(thumbnails[1]).boxShadow).toBe('rgb(255, 255, 255) 0px 0px 0px 1.5px');
});

test('lets initials and images partly cover the square before them, with a ring', () => {
    const { container } = renderStack([{ src: kapoenen }, { initials: 'JG', color: '#006622' }, { initials: 'G' }], 'small');
    const [first, second, third] = rects(container);
    const thumbnails = container.querySelectorAll('.st-thumbnail');

    expect(second.left).toBe(first.right - 1);
    expect(third.left).toBe(second.right - 1);
    expect(getComputedStyle(thumbnails[1]).boxShadow).not.toBe('none');
    expect(getComputedStyle(thumbnails[2]).boxShadow).not.toBe('none');
});

test('keeps fallback icons apart without a ring', () => {
    const { container } = renderStack([{ icon: 'group' }, { icon: 'group' }]);
    const [first, second] = rects(container);

    expect(second.left).toBe(first.right + 2);
    expect(getComputedStyle(container.querySelectorAll('.st-thumbnail')[1]).boxShadow).toBe('none');
});

test('keeps an image apart from a fallback icon before it, without a ring', () => {
    const { container } = renderStack([{ icon: 'group' }, { src: welpen }]);
    const [first, second] = rects(container);

    expect(second.left).toBe(first.right + 2);
    expect(getComputedStyle(container.querySelectorAll('.st-thumbnail')[1]).boxShadow).toBe('none');
});

test('overlaps the images around a value without an image or icon', () => {
    const { container } = renderStack([{ src: kapoenen }, {}, { src: welpen }]);
    const [first, second] = rects(container);

    expect(second.left).toBe(first.right - 1);
    expect(getComputedStyle(container.querySelectorAll('.st-thumbnail')[1]).boxShadow).not.toBe('none');
});

test('skips values without an image or icon', () => {
    const { container } = renderStack([{ src: kapoenen }, {}, { src: welpen }]);

    expect(container.querySelectorAll('.st-thumbnail')).toHaveLength(2);
});

test('takes no space when no value has an image or icon', () => {
    const { container } = renderStack([{}, {}]);

    expect(getComputedStyle(container.querySelector('.st-thumbnail-stack')!).display).toBe('none');
});
