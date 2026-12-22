import '@stamhoofd/scss/base/text-styles-output.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { loadLegacyStylesLast } from '../../tests/legacyStyles.ts';
import STSkeleton from './STSkeleton.vue';

test('is hidden from assistive technology and as high as the surrounding text', () => {
    const { container } = render(STSkeleton);
    container.style.fontSize = '20px';
    const skeleton = container.querySelector<HTMLElement>('.st-skeleton')!;

    expect(skeleton.getAttribute('aria-hidden')).toBe('true');
    expect(skeleton.getBoundingClientRect().width).toBe(50);
    expect(skeleton.getBoundingClientRect().height).toBe(20);
});

test('takes its size from the parent, also when the legacy styles load last', () => {
    const { container } = render(STSkeleton);
    expect(loadLegacyStylesLast()).toBeGreaterThan(0);
    container.style.setProperty('--st-skeleton-width', '120px');
    container.style.setProperty('--st-skeleton-height', '12px');
    const skeleton = container.querySelector<HTMLElement>('.st-skeleton')!;

    expect(skeleton.getBoundingClientRect().width).toBe(120);
    expect(skeleton.getBoundingClientRect().height).toBe(12);
});

test('never grows wider than its container', () => {
    const { container } = render(STSkeleton);
    container.style.width = '30px';
    container.style.setProperty('--st-skeleton-width', '120px');

    expect(container.querySelector('.st-skeleton')!.getBoundingClientRect().width).toBe(30);
});
