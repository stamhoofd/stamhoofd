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
            { title: 'Medische fiche', names: ['Medische fiche → Allergieën', 'Medische fiche → Medicatie'] },
            { title: 'Medische fiche → Huisarts', names: ['Medische fiche → Huisarts → Naam'] },
        ]);
        expect(groups.flatMap(group => group.builders).some(b => b instanceof GroupUIFilterBuilder)).toBe(false);
    });

    test('titles the questions of a subcategory with its questionnaire and its own name, instead of a filter to choose first', () => {
        const groups = getFilterBuilderGroupsForRecordCategories([medical]);

        expect(groups.map(group => group.title)).toEqual(['Medische fiche', 'Medische fiche → Huisarts']);
        expect(groups.flatMap(group => group.builders.map(b => b.namePrefix))).toEqual(['Medische fiche', 'Medische fiche', 'Medische fiche → Huisarts']);
        expect(groups.flatMap(group => group.builders).some(b => b instanceof GroupUIFilterBuilder)).toBe(false);
    });

    test('titles a subcategory of a questionnaire without questions of its own with both names', () => {
        const onlyDoctor = RecordCategory.create({
            name: TranslatedString.create('Medische fiche'),
            childCategories: [RecordCategory.create({ name: TranslatedString.create('Huisarts'), records: [doctor] })],
        });

        expect(getFilterBuilderGroupsForRecordCategories([onlyDoctor]).map(group => group.title)).toEqual(['Medische fiche → Huisarts']);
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
        expect(root.creatableBuilderGroups.map(group => group.title)).toEqual(['Medische fiche', 'Medische fiche → Huisarts']);
    });

    test('without a wrapper, has no relation for older links', () => {
        const groups = getFilterBuilderGroupsForRecordCategories([medical]);

        expect(groups.map(group => group.title)).toEqual(['Medische fiche', 'Medische fiche → Huisarts']);
    });
});

describe('getFilterBuilderGroupsForRecordCategories with a large questionnaire', () => {
    const questions = ['Allergieën', 'Medicatie', 'Dieet', 'Tetanus', 'Zwemmen'].map(name => record(name, RecordType.Checkbox));
    const extraQuestion = record('Bloedgroep', RecordType.Text);

    /** A questionnaire with the questions, and one more in a subcategory “Huisarts” when `withDoctor` is set. */
    function questionnaire({ withDoctor }: { withDoctor: boolean }) {
        return RecordCategory.create({
            name: TranslatedString.create('Medische fiche'),
            records: questions,
            childCategories: withDoctor ? [RecordCategory.create({ name: TranslatedString.create('Huisarts'), records: [doctor] })] : [],
        });
    }

    test('lists a questionnaire with five questions below its title, and makes one with six, its subcategory included, one filter named after it in Vragenlijsten', () => {
        const small = getFilterBuilderGroupsForRecordCategories([questionnaire({ withDoctor: false })]);
        expect(small.map(group => ({ title: group.title, count: group.builders.length }))).toEqual([{ title: 'Medische fiche', count: 5 }]);

        const groups = getFilterBuilderGroupsForRecordCategories([questionnaire({ withDoctor: true })]);

        expect(groups.map(group => group.title)).toEqual([$t('%8i')]);
        expect(groups[0].builders).toHaveLength(1);
        const list = groups[0].builders[0] as GroupUIFilterBuilder;
        expect(list).toBeInstanceOf(GroupUIFilterBuilder);
        expect(list.name).toBe('Medische fiche');
        // A list of filters, like Naam: it slides to its questions instead of adding a relation
        expect(list.isRelation).toBe(false);
    });

    test('titles a subcategory inside the filter of a large questionnaire with its own name', () => {
        const [group] = getFilterBuilderGroupsForRecordCategories([questionnaire({ withDoctor: true })]);
        const list = group.builders[0] as GroupUIFilterBuilder;

        expect(list.builderGroups.map(g => ({ title: g.title, names: g.builders.map(b => b.name) }))).toEqual([
            { title: undefined, names: questions.map(q => 'Medische fiche → ' + q.name.toString()) },
            { title: 'Huisarts', names: ['Medische fiche → Huisarts → Naam'] },
        ]);
        expect(list.builders.some(b => b instanceof GroupUIFilterBuilder)).toBe(false);
    });

    test('keeps the order of the questionnaires: a large one comes at its own place, small ones keep their title', () => {
        const groups = getFilterBuilderGroupsForRecordCategories([privacy, questionnaire({ withDoctor: true }), documents]);

        expect(groups.map(group => ({ title: group.title, names: group.builders.map(b => b.name) }))).toEqual([
            { title: 'Privacy', names: ['Privacy → Foto’s'] },
            { title: $t('%8i'), names: ['Medische fiche'] },
        ]);
    });

    test('lists all large questionnaires in one group Vragenlijsten', () => {
        const other = RecordCategory.create({ name: TranslatedString.create('Kampfiche'), records: questions.concat(extraQuestion) });
        const groups = getFilterBuilderGroupsForRecordCategories([questionnaire({ withDoctor: true }), privacy, other]);

        expect(groups.map(group => ({ title: group.title, names: group.builders.map(b => b.name) }))).toEqual([
            { title: $t('%8i'), names: ['Medische fiche', 'Kampfiche'] },
            { title: 'Privacy', names: ['Privacy → Foto’s'] },
        ]);
    });

    test('reads and builds a stored filter on a question of a large questionnaire as that question', () => {
        const root = new GroupUIFilterBuilder({ builderGroups: getFilterBuilderGroupsForRecordCategories([questionnaire({ withDoctor: true })], { wrapper: { details: FilterWrapperMarker } }) });
        const filter = { details: checked(questions[0]) };

        const read = root.fromStoredFilter(filter);

        expect(read.filters).toHaveLength(1);
        expect(read.filters[0].builder.name).toBe('Medische fiche → Allergieën');
        expect(read.build()).toEqual(filter);
    });

    test('reads a stored filter on two questions of a large questionnaire, also with “of”', () => {
        const root = new GroupUIFilterBuilder({ builderGroups: getFilterBuilderGroupsForRecordCategories([questionnaire({ withDoctor: true })]) });
        const filter = { $or: [checked(questions[0]), { recordAnswers: { [doctor.id]: { value: { $contains: 'Peeters' } } } }] };

        const read = root.fromStoredFilter(filter);

        expect(JSON.stringify(read.filters)).not.toContain('UnknownUIFilter');
        expect(read.filters.flatMap(f => f instanceof GroupUIFilter ? f.filters : [f]).map(f => f.builder.name)).toEqual(['Medische fiche → Allergieën', 'Medische fiche → Huisarts → Naam']);
        expect(read.build()).toEqual(filter);
    });

    test('still reads the relation Vragenlijsten of an older link to a large questionnaire', () => {
        const root = new GroupUIFilterBuilder({ builderGroups: getFilterBuilderGroupsForRecordCategories([questionnaire({ withDoctor: true })], { wrapper: { details: FilterWrapperMarker } }) });
        const filter = { details: { $and: [checked(questions[0]), checked(questions[1])] } };

        const read = root.fromFilter(filter) as GroupUIFilter;

        const relation = read.filters[0] as GroupUIFilter;
        expect(relation.builder.name).toBe($t('%8i'));
        expect(relation.filters.map(f => f.builder.name)).toEqual(['Medische fiche → Allergieën', 'Medische fiche → Medicatie']);
        expect(read.build()).toEqual(filter);
    });
});
