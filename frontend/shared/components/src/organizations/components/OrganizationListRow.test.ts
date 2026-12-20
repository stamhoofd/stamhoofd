import { File, Image, Organization, OrganizationMetaData } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { Column } from '#tables/classes/Column';
import OrganizationListRow from './OrganizationListRow.vue';

enableAutoUnmount(afterEach);

test.each([390, 1000])('wraps multiple organization labels and packages at %i px', async (width) => {
    await page.viewport(width, 800);
    const organization = Organization.create({ name: 'Chiro Antwerpen' });
    const values = ['Jeugdbeweging in de provincie Antwerpen', 'Vereniging met uitgebreide werking en evenementen'];
    const columns = ['tags', 'activePackages'].map(id => new Column<Organization, string[]>({
        id, name: id, getValue: () => values, format: entries => entries.join(', '),
    }));
    const wrapper = mount(OrganizationListRow, { attachTo: document.body, props: { organization, columns } });
    for (const column of columns) {
        const label = column.name + ': ' + values.join(', ');
        const text = wrapper.findAll('span').find(el => !el.element.childElementCount && el.text() === label)!.element;
        expect(text.clientWidth).toBeGreaterThan(0);
        expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
    }
});

test('keeps partially completed setup steps visible even when the column uses gray text', () => {
    const organization = Organization.create({ name: 'Chiro Antwerpen' });
    const progress = new Column<Organization, string>({
        id: 'setupSteps', name: 'Vlagmoment', getValue: () => '2/5', getStyle: () => 'gray',
    });
    const wrapper = mount(OrganizationListRow, { props: { organization, columns: [progress] } });
    expect(wrapper.text()).toContain('Vlagmoment: 2/5');
});

test('shows the organization logo, falls back to its initials and updates reused rows', async () => {
    const logo = Image.create({ source: new File({ id: 'logo', server: 'https://files.example.com', path: 'logo.jpg', size: 1000 }) });
    vi.spyOn(logo, 'getPathForSize').mockReturnValue('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>');
    const organization = Organization.create({ name: 'Scouts Sint-Jan Hasselt', meta: OrganizationMetaData.create({ color: '#d6336c', squareLogo: logo }) });
    const city = new Column<Organization, string>({ name: 'city', getValue: () => 'Gent' });
    const wrapper = mount(OrganizationListRow, { props: { organization, columns: [city] } });
    expect(wrapper.get('img').attributes('src')).toBe(logo.getPathForSize(36, 36));
    await wrapper.get('img').trigger('error');
    expect(wrapper.get('[data-initials]').attributes('data-initials')).toBe('SSJ');
    expect(wrapper.getComponent(STThumbnail).props('color')).toBe('#d6336c');
    expect(wrapper.text()).toContain('Gent');
    await wrapper.setProps({ organization: Organization.create({ name: 'Chiro Antwerpen' }), columns: [] });
    expect(wrapper.get('[data-initials]').attributes('data-initials')).toBe('CA');
    expect(wrapper.text()).toBe('Chiro Antwerpen');
    expect(wrapper.find('img').exists()).toBe(false);
});
