import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import Radio from '../inputs/Radio.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import { DateFilterBuilder, DateUIFilter } from './DateUIFilter';
import { UIDateFilterMode } from './DateUIFilterTypes';
import DateUIFilterView from './DateUIFilterView.vue';

const invoicedAt = new DateFilterBuilder({ key: 'invoicedAt', name: 'Factuurdatum', nullable: true });

function renderView(filter: DateUIFilter) {
    render(DateUIFilterView, {
        props: { filter },
        global: {
            config: { globalProperties: { $t: (key: string) => $t(key) } as any },
            components: { Radio, STList, STListItem },
        },
    });
}

describe('DateUIFilterView', () => {
    test.each([
        [UIDateFilterMode.GreaterThan, 'Groter dan...'],
        [UIDateFilterMode.LessThan, 'Kleiner dan...'],
    ])('fills a date when %s is chosen on a filter without a date', async (mode, label) => {
        const filter = reactive<object>(new DateUIFilter({ builder: invoicedAt, value: null, mode: UIDateFilterMode.Equals })) as DateUIFilter;
        renderView(filter);

        await page.getByText(label).click();

        await expect.poll(() => filter.mode).toBe(mode);
        expect(filter.value).toBeInstanceOf(Date);
        expect(filter.build()).not.toBeNull();
    });

    test('keeps an empty date for not equals', async () => {
        const filter = reactive<object>(new DateUIFilter({ builder: invoicedAt, value: null, mode: UIDateFilterMode.Equals })) as DateUIFilter;
        renderView(filter);

        await page.getByText('Niet gelijk aan...').click();

        await expect.poll(() => filter.mode).toBe(UIDateFilterMode.NotEquals);
        expect(filter.value).toBeNull();
    });
});
