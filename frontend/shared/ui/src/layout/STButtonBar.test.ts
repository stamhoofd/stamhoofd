import '../../.storybook/preview.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STButton from '../actions/STButton.vue';
import STButtonBar from './STButtonBar.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';

function buttons() {
    return [
        h(STButton, { variant: 'primary', icon: 'add' }, () => 'Lid inschrijven'),
        h(STButton, { variant: 'text', icon: 'book' }, () => 'Documentatie'),
        h(STButton, { variant: 'text', icon: 'trash' }, () => 'Verwijderen'),
    ];
}

function renderBar(props: InstanceType<typeof STButtonBar>['$props'], width: number) {
    const screen = render(() => h('div', { style: `width: ${width}px` }, [h(STButtonBar, props, buttons)]));
    const bar = screen.container.querySelector('.style-button-bar')!;
    return { screen, bar, rects: [...bar.querySelectorAll('.st-button')].map(button => button.getBoundingClientRect()) };
}

test('puts the buttons in a row from the left, 15 px apart and centered on each other', () => {
    const { bar, rects } = renderBar({}, 800);
    const [first, second, third] = rects;

    expect(bar.tagName).toBe('DIV');
    expect(first!.left).toBe(bar.getBoundingClientRect().left);
    expect(second!.left - first!.right).toBe(15);
    expect(third!.left - second!.right).toBe(15);
    expect(second!.top + second!.height / 2).toBe(first!.top + first!.height / 2);
});

test('ends at the right side with align right, in the same order', () => {
    const { bar, rects } = renderBar({ align: 'right' }, 800);
    const [first, second, third] = rects;

    expect(third!.right).toBe(bar.getBoundingClientRect().right);
    expect(first!.left).toBeLessThan(second!.left);
    expect(second!.left).toBeLessThan(third!.left);
});

test('moves buttons that do not fit to the next row', () => {
    const { rects } = renderBar({}, 300);

    expect(rects.at(-1)!.top).toBeGreaterThanOrEqual(rects[0]!.bottom + 15);
    expect(rects.every(rect => rect.left >= rects[0]!.left)).toBe(true);
});

test('does not change the size or spacing of its buttons and passes clicks through', async () => {
    const click = vi.fn();
    const screen = render(() => h('div', [
        h(STButtonBar, () => h(STButton, { onClick: click }, () => 'Opslaan')),
        h(STButton, { class: 'outside' }, () => 'Opslaan'),
    ]));
    const inside = screen.container.querySelector('.style-button-bar .st-button')!;
    const outside = screen.container.querySelector('.st-button.outside')!;

    for (const property of ['height', 'padding', 'margin', 'font-size']) {
        expect(getComputedStyle(inside).getPropertyValue(property), property).toBe(getComputedStyle(outside).getPropertyValue(property));
    }
    expect(inside.getBoundingClientRect().width).toBe(outside.getBoundingClientRect().width);

    await screen.getByRole('button', { name: 'Opslaan' }).first().click();
    expect(click).toHaveBeenCalledOnce();
});

test('keeps the same distance below a list as the legacy button bar', () => {
    const list = () => h(STList, () => h(STListItem, () => 'Kapoenen'));
    const screen = render(() => h('div', [
        h('div', { class: 'new' }, [list(), h(STButtonBar, buttons)]),
        h('div', { class: 'legacy' }, [list(), h('p', { class: 'style-button-bar' }, buttons())]),
    ]));
    const distance = (name: string) => {
        const group = screen.container.querySelector(`.${name}`)!;
        return group.querySelector('.style-button-bar')!.getBoundingClientRect().top - group.querySelector('.st-list')!.getBoundingClientRect().bottom;
    };

    expect(distance('new')).toBe(15);
    expect(distance('new')).toBe(distance('legacy'));
});

test('size small places small buttons 8 px apart, without space above them', () => {
    const { container } = render(() => h('div', [
        h('p', 'Kapoenen'),
        h(STButtonBar, { size: 'small' }, () => [h(STButton, { size: 'small' }, () => 'Oplossen'), h(STButton, { size: 'small' }, () => 'Meer info')]),
    ]));
    const [first, second] = [...container.querySelectorAll('.st-button')].map(button => button.getBoundingClientRect());

    expect(second!.left - first!.right).toBe(8);
    expect(getComputedStyle(container.querySelector('.st-button-bar')!).marginTop).toBe('0px');
});
