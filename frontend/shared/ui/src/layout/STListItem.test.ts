import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import STListItem from './STListItem.vue';

test('renders the footer below the text and the right slot, above the divider', () => {
    const { container } = render(() => h(STListItem, null, {
        default: () => h('span', 'Welpen'),
        right: () => h('span', { style: 'display: inline-block; height: 60px' }, 'Volzet'),
        footer: () => h('span', 'Wachtlijst'),
    }));
    const main = container.querySelector('.st-list-item > .main')!;
    const footer = main.querySelector(':scope > .footer')!;
    expect(footer.textContent).toBe('Wachtlijst');
    expect(footer.nextElementSibling?.tagName).toBe('HR');
    expect(footer.getBoundingClientRect().top).toBeGreaterThanOrEqual(main.querySelector('.right')!.getBoundingClientRect().bottom);
});

test('renders no footer without the slot', () => {
    const { container } = render(() => h(STListItem, null, { default: () => 'Welpen' }));
    expect(container.querySelector('.footer')).toBeNull();
});

test('shows the click layer while pressed, and only for rows with the prop', async () => {
    const pressed = ref(false);
    const { container } = render(() => [
        h(STListItem, { pressed: pressed.value }, { default: () => 'Welpen' }),
        h(STListItem, null, { default: () => 'Kapoenen' }),
    ]);
    const [row, other] = container.querySelectorAll('.st-list-item');
    expect(getComputedStyle(row, '::before').opacity).toBe('0');
    expect(getComputedStyle(other, '::before').content).toBe('none');

    pressed.value = true;
    await nextTick();
    expect(getComputedStyle(row, '::before').opacity).toBe('1');
});

test('centers the left slot in the row with leftAlign center, like the left-center class', async () => {
    const leftAlign = ref<'top' | 'center'>('top');
    const { container } = render(() => h(STListItem, { leftAlign: leftAlign.value }, {
        left: () => h('span', { class: 'thumbnail', style: 'display: block; width: 20px; height: 20px' }),
        default: () => h('span', { style: 'display: block; height: 100px' }, 'Welpen'),
    }));
    const row = container.querySelector('.st-list-item')!;
    const thumbnail = row.querySelector('.thumbnail')!;
    const text = row.querySelector('.middle')!;
    const center = (element: Element) => element.getBoundingClientRect().top + element.getBoundingClientRect().height / 2;

    expect(row.classList.contains('left-center')).toBe(false);
    expect(center(thumbnail)).toBeLessThan(center(text) - 30);

    leftAlign.value = 'center';
    await nextTick();
    expect(row.classList.contains('left-center')).toBe(true);
    expect(center(thumbnail)).toBeCloseTo(center(text), 0);
});

test('places the items of the right slot side by side with rightLayout stack, like the right-stack class', async () => {
    const rightLayout = ref<'default' | 'stack'>('default');
    const { container } = render(() => h(STListItem, { rightLayout: rightLayout.value }, {
        default: () => 'Welpen',
        right: () => [
            h('span', { class: 'first', style: 'display: block; width: 20px; height: 20px' }),
            h('span', { class: 'second', style: 'display: block; width: 20px; height: 40px' }),
        ],
    }));
    const row = container.querySelector('.st-list-item')!;
    const first = () => row.querySelector('.first')!.getBoundingClientRect();
    const second = () => row.querySelector('.second')!.getBoundingClientRect();

    expect(row.classList.contains('right-stack')).toBe(false);
    expect(second().top).toBeGreaterThanOrEqual(first().bottom);

    rightLayout.value = 'stack';
    await nextTick();
    expect(row.classList.contains('right-stack')).toBe(true);
    expect(second().left - first().right).toBe(10);
    expect(first().top + first().height / 2).toBeCloseTo(second().top + second().height / 2, 0);
    expect(second().right).toBeCloseTo(row.querySelector('.right')!.getBoundingClientRect().right, 0);
});

test('keeps classes of the view next to the classes of the props', () => {
    const { container } = render(() => h(STListItem, { class: 'right-stack theme-error', leftAlign: 'center', rightAlign: 'top' }, { default: () => 'Welpen' }));
    const row = container.querySelector('.st-list-item')!;

    expect([...row.classList]).toEqual(expect.arrayContaining(['left-center', 'right-stack', 'right-top', 'theme-error']));
});

test('smartphoneLeft inline places the thumbnail before the title on a phone, with the details below both', () => {
    // The browser tests run at 414 px, the width of a phone
    const { container } = render(() => h(STListItem, { smartphoneLeft: 'inline' }, {
        left: () => h('div', { style: 'width: 36px; height: 36px' }),
        default: () => [h('h3', { style: 'margin-top: 0' }, 'Demovereniging'), h('p', { style: 'margin: 0' }, 'Rekening')],
    }));
    const left = container.querySelector('.left')!.getBoundingClientRect();
    const title = document.createRange();
    title.selectNodeContents(container.querySelector('h3')!);
    const text = title.getBoundingClientRect();
    const details = container.querySelector('p')!.getBoundingClientRect();

    expect(text.left).toBe(left.right + 12);
    expect(text.top + text.height / 2).toBeCloseTo(left.top + left.height / 2, 0);
    expect(details.left).toBe(left.left);
    expect(details.top).toBeGreaterThan(left.bottom);
});

test('places the parts of the footer 10 px apart, unless a part has its own spacing', () => {
    const { container } = render(() => h(STListItem, null, {
        default: () => 'Welpen',
        footer: () => [h('div', 'Melding'), h('div', 'Knoppen'), h('div', { class: 'spaced' }, 'Meer'), h('style', 'div { margin: 0 } .footer > .spaced { margin-top: 15px }')],
    }));
    const margins = [...container.querySelectorAll('.footer > div')].map(part => getComputedStyle(part).marginTop);

    expect(margins).toEqual(['0px', '10px', '15px']);
});

test('keeps the text at the top next to a higher right slot with textAlign top', async () => {
    const screen = render(STListItem, { slots: { default: () => h('span', 'Titel'), right: () => h('div', { style: 'height: 200px' }) } });
    const getTop = () => screen.container.querySelector('.middle')!.getBoundingClientRect().top - screen.container.querySelector('.st-list-item')!.getBoundingClientRect().top;
    expect(getTop()).toBeGreaterThan(50);
    await screen.rerender({ textAlign: 'top' });
    expect(getTop()).toBeLessThan(5);
});
