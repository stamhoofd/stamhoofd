import '@stamhoofd/scss/base/text-styles-output.scss';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, nextTick } from 'vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';

afterEach(() => {
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, isPrimary: true }));
});

function renderDraggableList() {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

    // An .st-view has `contain`, so it is the containing block of the fixed drag ghost
    const Wrapper = defineComponent({
        setup() {
            return () => h('div', { style: { position: 'absolute', left: '200px', top: '150px', width: '400px', height: '400px', contain: 'strict' } }, [
                h(STList, { modelValue: items, draggable: true }, {
                    item: ({ item }: { item: { id: string } }) => h(STListItem, { 'data-testid': `item-${item.id}` }, {
                        default: () => item.id,
                        right: () => h('span', { 'class': 'icon drag', 'data-testid': `handle-${item.id}` }),
                    }),
                }),
            ]);
        },
    });

    return render(Wrapper);
}

test('keeps the drag ghost under the dragged item when an ancestor is the containing block', async () => {
    const screen = renderDraggableList();
    // sortablejs-vue3 creates the Sortable instance in a watcher
    await nextTick();
    const item = screen.getByTestId('item-a').element() as HTMLElement;
    const handle = screen.getByTestId('handle-a').element() as HTMLElement;

    const itemRect = item.getBoundingClientRect();
    const handleRect = handle.getBoundingClientRect();
    const x = handleRect.left + handleRect.width / 2;
    const y = handleRect.top + handleRect.height / 2;

    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, isPrimary: true, button: 0, clientX: x, clientY: y }));
    const ghost = await vi.waitFor(() => {
        document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, isPrimary: true, clientX: x, clientY: y + 1 }));
        const element = document.querySelector<HTMLElement>('.sortable-fallback');
        expect(element).not.toBeNull();
        return element!;
    });

    // The row stays as an empty space where it will drop, and the ghost that follows the pointer is faded
    expect(getComputedStyle(item.querySelector('.middle')!).visibility).toBe('hidden');
    expect(getComputedStyle(ghost).opacity).toBe('0.8');

    // The ghost follows the pointer through its transform; only its starting position matters here
    ghost.style.transform = 'none';
    const ghostRect = ghost.getBoundingClientRect();
    expect(ghostRect.left).toBeCloseTo(itemRect.left, 0);
    expect(ghostRect.top).toBeCloseTo(itemRect.top, 0);
});

test('fades and slides rows in and out with animation, also disabled and full-border rows', () => {
    const { container } = render(() => h(STList, { withAnimation: true }, () => [
        h(STListItem, { key: 'a', disabled: true }, () => 'Kapoenen'),
        h(STListItem, { key: 'b', class: 'full-border' }, () => 'Welpen'),
        h(STListItem, { key: 'c', class: 'full-border' }, () => 'Jonggivers'),
    ]));
    const [entering, startsLeaving, leaving] = container.querySelectorAll<HTMLElement>('.st-list-item');

    entering.classList.add('list-enter-active', 'list-enter-from');
    entering.getAnimations().forEach(transition => transition.finish());
    expect([getComputedStyle(entering).opacity, getComputedStyle(entering).transform]).toEqual(['0', 'matrix(1, 0, 0, 1, 30, 0)']);

    // A row whose enter was cancelled keeps list-enter-from without list-enter-active, and stays hidden while it leaves
    startsLeaving.classList.add('list-enter-from', 'list-leave-active', 'list-leave-from');
    startsLeaving.getAnimations().forEach(transition => transition.finish());
    expect(getComputedStyle(startsLeaving).opacity).toBe('0');
    expect(getComputedStyle(startsLeaving).position).toBe('absolute');

    leaving.classList.add('list-leave-active', 'list-leave-to');
    leaving.getAnimations().forEach(transition => transition.finish());
    expect([getComputedStyle(leaving).position, getComputedStyle(leaving).opacity]).toEqual(['absolute', '0']);
});

const illustration = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#e3eaf8"/></svg>');

test.each([
    ['plain', {}],
    ['animated', { withAnimation: true }],
] as const)('shows images in the left slot as illustrations with the illustration variant (%s list)', async (_, props) => {
    const row = (key: string) => h(STListItem, { key }, { left: () => h('img', { src: illustration, alt: '' }), default: () => 'Groepen' });
    const { container } = render(() => [
        h(STList, { ...props, variant: 'illustration' }, () => [row('a')]),
        h(STList, { ...props, class: 'illustration-list' }, () => [row('b')]),
        h(STList, props, () => [row('c')]),
    ]);
    const [list, legacy, plain] = container.querySelectorAll('.st-list');
    await Promise.all([...container.querySelectorAll('img')].map(image => image.decode()));

    expect(list.classList.contains('illustration-list')).toBe(true);
    expect(plain.classList.contains('illustration-list')).toBe(false);
    expect(list.querySelector('img')!.getBoundingClientRect().width).toBe(32);
    expect(list.querySelector('img')!.getBoundingClientRect().height).toBe(32);
    expect(list.getBoundingClientRect().height).toBe(legacy.getBoundingClientRect().height);
    expect(plain.querySelector('img')!.getBoundingClientRect().width).toBe(64);
});

test('shows illustrations in a draggable list with the illustration variant', async () => {
    const { container } = render(() => h(STList, { modelValue: [{ id: 'a' }], draggable: true, variant: 'illustration' }, {
        item: () => h(STListItem, null, { left: () => h('img', { src: illustration, alt: '' }), default: () => 'Groepen' }),
    }));
    await nextTick();

    expect(container.querySelector('.st-list')!.classList.contains('illustration-list')).toBe(true);
    expect(container.querySelector('img')!.getBoundingClientRect().width).toBe(32);
});
