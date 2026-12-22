import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STCard from './STCard.vue';
import STCardGroup from './STCardGroup.vue';

const slots = { default: () => [h(STCard, { title: 'Account' }), h(STCard, { title: 'Doelgroep' }), h(STCard, { title: 'Tags' })] };

function tops(container: Element) {
    return [...container.querySelectorAll('.st-card')].map(card => Math.round(card.getBoundingClientRect().top));
}

test('stacks the cards with a gap of 10 px', () => {
    const screen = render(STCardGroup, { slots });
    const cards = [...screen.container.querySelectorAll('.st-card')].map(card => card.getBoundingClientRect());
    expect(cards[1].top - cards[0].bottom).toBe(10);
    expect(cards[1].left).toBe(cards[0].left);
});

test('places the cards next to each other with columns, and wraps them where there is no room', () => {
    const wide = render(STCardGroup, { props: { columns: true }, slots });
    wide.container.style.width = '600px';
    expect(new Set(tops(wide.container)).size).toBe(1);

    wide.container.style.width = '300px';
    expect(new Set(tops(wide.container)).size).toBe(2);
});
