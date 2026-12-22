import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STGrid from './STGrid.vue';
import STGridItem from './STGridItem.vue';

function row(props: Record<string, unknown>, title: string, price: string) {
    return h(STGridItem, props, {
        left: () => h('span', { class: 'thumbnail', style: 'display: block; width: 36px; height: 36px' }),
        default: () => title,
        middleRight: () => '1 x',
        right: () => price,
    });
}

test('lines up the columns of all rows', () => {
    const screen = render(STGrid, {
        slots: {
            default: () => [
                row({ 'data-testid': 'first' }, 'Inschrijving', '€ 45,00'),
                row({ 'data-testid': 'second' }, 'Een veel langere omschrijving', '€ 1.250,00'),
            ],
        },
    });
    const first = screen.getByTestId('first').element();
    const second = screen.getByTestId('second').element();
    for (const column of ['.left', '.middle', '.middle-right', '.right']) {
        expect(first.querySelector(column)!.getBoundingClientRect().left).toBe(second.querySelector(column)!.getBoundingClientRect().left);
    }
});
