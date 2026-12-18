import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STTag from '#typography/STTag.vue';
import STTableRowFooter from './STTableRowFooter.vue';

test('wraps metadata onto another line when the tags do not fit together', () => {
    const { container } = render(STTableRowFooter, {
        slots: {
            default: () => [
                h(STTag, { icon: 'location', label: 'Ontmoetingscentrum' }),
                h(STTag, { icon: 'date-time', label: 'Zaterdag 14 december' }),
            ],
        },
    });
    container.style.width = '200px';
    const [first, second] = container.querySelectorAll('.st-tag');
    expect(second!.getBoundingClientRect().top).toBeGreaterThanOrEqual(first!.getBoundingClientRect().bottom);
});
