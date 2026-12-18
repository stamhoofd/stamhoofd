import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STTableRowSkeleton from './STTableRowSkeleton.vue';

test('keeps the placeholder out of the accessibility tree and tab order', () => {
    const { container } = render(STTableRowSkeleton);
    const row = container.querySelector('article')!;
    expect(row.getAttribute('aria-hidden')).toBe('true');
    expect(row.querySelector('button, input, [tabindex]')).toBeNull();
    expect(row.querySelectorAll('.detail')).toHaveLength(1);
});

test('reserves space for extra details without overflowing a narrow list', async () => {
    const { container, rerender } = render(STTableRowSkeleton, { props: { details: 0 } });
    container.style.width = '280px';
    const row = container.querySelector('article')!;
    const compact = row.clientHeight;
    await rerender({ details: 2 });
    expect(row.clientHeight).toBeGreaterThan(compact);
    expect(row.scrollWidth).toBe(row.clientWidth);
    const heading = row.querySelector('.heading')!.getBoundingClientRect();
    const value = row.querySelector('.value')!.getBoundingClientRect();
    expect(value.top).toBe(heading.top);
    expect(value.left).toBeGreaterThan(heading.right);
});
