import { Column } from '#tables/classes/Column';
import type { ListRow } from '#tables/classes/ListRow';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, test } from 'vitest';
import TableListRow from './TableListRow.vue';

enableAutoUnmount(afterEach);

type Row = { name: string; city: string; note: string; logo: string; createdAt: Date };
const row: Row = { name: 'Lotte', city: 'Gent', note: '', logo: 'logo', createdAt: new Date('2020-03-10T12:00:00Z') };
const listRow: ListRow<Row> = {
    getTitle: row => row.name,
    titleFields: ['name'],
    thumbnail: { field: 'logo', get: () => ({ icon: 'card' }) },
    isDefaultField: () => true,
    getContent: (_, fields) => ({ facts: [fields.text('city'), fields.text('note')] }),
};
const [name, city, note, logo] = (['name', 'city', 'note', 'logo'] as const).map(id => new Column<Row, string>({ id, name: 'Label ' + id, getValue: row => row[id] }));
const createdAt = new Column<Row, Date>({ id: 'createdAt', name: 'Aangemaakt', getValue: row => row.createdAt, format: () => '10/03/2020' });

function getLines(columns: Column<Row, any>[]) {
    return mount(TableListRow<Row>, { props: { row, columns, listRow } }).findAll('.st-fact-line').map(line => line.text());
}

test('puts the chosen fields without a place of their own on a last line, with their name', () => {
    expect(getLines([city, createdAt])).toEqual(['Gent', 'Aangemaakt 10 mrt 2020']);
});

test('gives everything its place in the row', () => {
    const wrapper = mount(TableListRow<Row>, { props: { row, columns: [], listRow: { ...listRow, getContent: () => ({
        suffix: '#12',
        titleIcons: [{ icon: 'group', label: 'Ledenadministratie' }],
        facts: [{ value: 'Mislukt', icon: 'error', iconVariant: 'error' }],
        details: [{ label: '2x Pasta\n1x Soep' }, { label: '' }],
        value: '€ 5',
        pills: [undefined, { label: 'za 13 feb', icon: 'truck', iconLabel: 'Levering' }],
    }) } } });
    expect(wrapper.get('.title').text()).toBe('Lotte #12');
    expect(wrapper.get('.title [role="img"]').attributes('aria-label')).toBe('Ledenadministratie');
    expect(wrapper.get('.description .st-fact-line').text()).toBe('Mislukt');
    expect(wrapper.findAll('.description .st-secondary-text').map(detail => detail.text())).toEqual(['2x Pasta\n1x Soep']);
    expect(wrapper.find('.description .icon.error').exists()).toBe(true);
    expect(wrapper.get('.right').text()).toBe('za 13 feb');
    expect(wrapper.get('.right [role="img"]').attributes('aria-label')).toBe('Levering');
    expect(wrapper.get('.value').text()).toBe('€ 5');
});

test('leaves out empty values, what the thumbnail shows and what repeats the title', () => {
    expect(getLines([name, note, logo])).toEqual([]);
});

test('keeps a field that happens to have the same value as the title', () => {
    const answer = new Column<Row, string>({ id: 'answer', name: 'Naam leerling', getValue: () => row.name });
    expect(getLines([answer])).toEqual(['Naam leerling Lotte']);
});

test('hides a field that is not chosen', () => {
    expect(getLines([])).toEqual([]);
});
