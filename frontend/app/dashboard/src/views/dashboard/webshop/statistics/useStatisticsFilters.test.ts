import { PrivateWebshop, Product, TranslatedString, WebshopPreview } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { nextTick, shallowRef } from 'vue';
import { useStatisticsFilters } from './useStatisticsFilters';

test('[Regression] a change in the webshop does not replace a filter that is being edited', async () => {
    const webshop = shallowRef<PrivateWebshop | null>(PrivateWebshop.create({ products: [Product.create({ name: TranslatedString.create('Toegang') })] }));
    let state!: ReturnType<typeof useStatisticsFilters>;
    render({
        setup() {
            state = useStatisticsFilters(WebshopPreview.create({}), webshop, shallowRef([]), () => {});
            return () => null;
        },
    });
    const change = async (name: string) => {
        webshop.value = PrivateWebshop.create({ products: [Product.create({ name: TranslatedString.create(name) })] });
        await nextTick();
    };
    const first = state.filters.value;
    await change('Inkom');
    const second = state.filters.value;
    expect(second).not.toBe(first);

    // There is no page here to show the filter sheet in
    state.openFilter(new MouseEvent('click')).catch(() => {});
    await change('Entree');
    expect(state.filters.value).toBe(second);
});
