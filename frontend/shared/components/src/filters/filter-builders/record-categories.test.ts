import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker, RecordCategory, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { GroupUIFilter, GroupUIFilterBuilder } from '../GroupUIFilter';
import { UnknownUIFilter } from '../UnknownUIFilter';
import { getFilterBuilderGroupsForRecordCategories } from './record-categories';

function record(name: string, type: RecordType) {
    return RecordSettings.create({ name: TranslatedString.create(name), type });
}

const allergies = record('Allergieën', RecordType.Checkbox);
const medication = record('Medicatie', RecordType.Checkbox);
const doctor = record('Naam', RecordType.Text);
const photos = record('Foto’s', RecordType.Checkbox);

const medical = RecordCategory.create({
    name: TranslatedString.create('Medische fiche'),
    records: [allergies, medication],
    childCategories: [RecordCategory.create({ name: TranslatedString.create('Huisarts'), records: [doctor] })],
});
const privacy = RecordCategory.create({ name: TranslatedString.create('Privacy'), records: [photos] });
const documents = RecordCategory.create({ name: TranslatedString.create('Documenten'), records: [record('Identiteitskaart', RecordType.File)] });
const empty = RecordCategory.create({ name: TranslatedString.create('Leeg') });

function checked(recordSettings: RecordSettings): StamhoofdFilter {
    return { recordAnswers: { [recordSettings.id]: { selected: { $in: [true] } } } };
}

describe('getFilterBuilderGroupsForRecordCategories', () => {
    test('gives each questionnaire its own group, titled with its name, in the order of the questionnaires', () => {
        const groups = getFilterBuilderGroupsForRecordCategories([privacy, medical]);

        expect(groups.map(group => ({ title: group.title, names: group.builders.map(b => b.name) }))).toEqual([
            { title: 'Privacy', names: ['Privacy → Foto’s'] },
            { title: 'Medische fiche', names: ['Medische fiche → Allergieën', 'Medische fiche → Medicatie', 'Medische fiche → Huisarts → Naam'] },
        ]);
        expect(groups.flatMap(group => group.builders).some(b => b instanceof GroupUIFilterBuilder)).toBe(false);
    });

    test('lists the questions of a subcategory in the group of its questionnaire, with the subcategory in the name prefix', () => {
        const [group] = getFilterBuilderGroupsForRecordCategories([medical]);

        expect(group.builders.map(b => b.namePrefix)).toEqual(['Medische fiche', 'Medische fiche', 'Medische fiche → Huisarts']);
    });

    test('gives no group to a questionnaire without questions to filter on', () => {
        const groups = getFilterBuilderGroupsForRecordCategories([empty, documents, privacy]);

        expect(groups.map(group => group.title)).toEqual(['Privacy']);
    });

    test('reads and builds a question inside the wrapper', () => {
        const root = new GroupUIFilterBuilder({ builderGroups: getFilterBuilderGroupsForRecordCategories([medical], { wrapper: { details: FilterWrapperMarker } }) });
        const filter = { details: checked(allergies) };

        const read = root.fromFilter(filter) as GroupUIFilter;

        expect(read.filters).toHaveLength(1);
        expect(read.filters[0].builder.name).toBe('Medische fiche → Allergieën');
        expect(read.build()).toEqual(filter);
    });

    test('with a wrapper, still reads the relation Vragenlijsten of an older link, but does not offer it', () => {
        const groups = getFilterBuilderGroupsForRecordCategories([medical], { wrapper: { details: FilterWrapperMarker } });
        const root = new GroupUIFilterBuilder({ builderGroups: groups });
        const filter = { details: { $and: [checked(allergies), checked(medication)] } };

        const read = root.fromFilter(filter) as GroupUIFilter;

        expect(read.filters).toHaveLength(1);
        const relation = read.filters[0] as GroupUIFilter;
        expect(relation).toBeInstanceOf(GroupUIFilter);
        expect(relation.builder.name).toBe($t('%8i'));
        expect(relation.filters.map(f => f.builder.name)).toEqual(['Medische fiche → Allergieën', 'Medische fiche → Medicatie']);
        expect(relation.filters.some(f => f instanceof UnknownUIFilter)).toBe(false);
        expect(read.build()).toEqual(filter);
        expect(root.creatableBuilderGroups.map(group => group.title)).toEqual(['Medische fiche']);
    });

    test('without a wrapper, has no relation for older links', () => {
        const groups = getFilterBuilderGroupsForRecordCategories([medical]);

        expect(groups.map(group => group.title)).toEqual(['Medische fiche']);
    });
});
