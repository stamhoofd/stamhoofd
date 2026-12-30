import '@stamhoofd/scss/base/reset.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STSidebarItem from './STSidebarItem.vue';
import STSidebarSection from './STSidebarSection.vue';

test('the title names the section and is a heading', async () => {
    const screen = render(STSidebarSection, { props: { title: 'Zones' }, slots: { default: () => h(STSidebarItem, { label: 'Balkon' }) } });

    await expect.element(screen.getByRole('heading', { name: 'Zones', level: 2 })).toBeVisible();
    await expect.element(screen.getByRole('region', { name: 'Zones' }).getByRole('button', { name: 'Balkon' })).toBeVisible();
});

test('the title starts at the content of the items', () => {
    const screen = render(STSidebarSection, { props: { title: 'Zones' }, slots: { default: () => h(STSidebarItem, { label: 'Balkon' }) } });
    const left = (text: string) => screen.getByText(text).element().getBoundingClientRect().left;

    expect(left('Zones')).toBe(left('Balkon'));
});

test('a line separates sections with fields, not the first one', () => {
    const screen = render(() => h('div', ['Zone', 'Zetels'].map(title => h(STSidebarSection, { title, variant: 'fields' }))));
    const borders = [...screen.container.querySelectorAll('section')].map(section => getComputedStyle(section).borderTopStyle);

    expect(borders).toEqual(['none', 'solid']);
});
