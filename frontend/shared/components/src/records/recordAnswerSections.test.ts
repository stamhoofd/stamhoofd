import type { ObjectWithRecords, RecordAnswer } from '@stamhoofd/structures';
import { RecordCategory, RecordCheckboxAnswer, RecordSettings, RecordTextAnswer, RecordType, TranslatedString } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { getRecordAnswerSections } from './recordAnswerSections.ts';

const question = (name: string, type = RecordType.Text) => RecordSettings.create({ name: TranslatedString.create(name), type });
const category = (name: string, records: RecordSettings[], childCategories: RecordCategory[] = []) => RecordCategory.create({ name: TranslatedString.create(name), records, childCategories });

function withAnswers(answers: RecordAnswer[]) {
    const map = new Map(answers.map(answer => [answer.settings.id, answer]));
    return {
        getRecordAnswers: () => map,
        isRecordEnabled: () => true,
        isRecordCategoryEnabled: () => true,
        doesMatchFilter: () => true,
    } as unknown as ObjectWithRecords;
}

test('gives a subcategory with questions its own section and shows one with only checkboxes as a row', () => {
    const nuts = question('Noten', RecordType.Checkbox);
    const gluten = question('Gluten', RecordType.Checkbox);
    const contact = question('Naam contactpersoon');
    const allergies = category('Allergieën', [nuts, gluten]);
    const emergency = category('Noodcontact', [contact]);
    const general = question('Opmerkingen');
    const value = withAnswers([
        RecordCheckboxAnswer.create({ settings: nuts, selected: true, comments: 'EpiPen in de rugzak' }),
        RecordCheckboxAnswer.create({ settings: gluten, selected: false }),
        RecordTextAnswer.create({ settings: contact, value: 'An' }),
    ]);

    const sections = getRecordAnswerSections(category('Medisch', [general], [allergies, emergency]), value);

    expect(sections.map(section => [section.title, section.rows.map(row => row.label)])).toEqual([
        ['Medisch', ['Opmerkingen', 'Allergieën']],
        ['Medisch: Noodcontact', ['Naam contactpersoon']],
    ]);
    expect(sections[0]!.rows[1]).toMatchObject({ record: null, selected: [{ value: 'Noten', description: 'EpiPen in de rugzak' }] });
});

test('starts with the subcategory when the category has no questions of its own', () => {
    const emergency = category('Noodcontact', [question('Naam contactpersoon')]);
    const sections = getRecordAnswerSections(category('Medisch', [], [emergency]), withAnswers([]));

    expect(sections.map(section => section.id)).toEqual([emergency.id]);
});

test('shows every checkbox as a question when one of them was never answered', () => {
    const nuts = question('Noten', RecordType.Checkbox);
    const gluten = question('Gluten', RecordType.Checkbox);
    const allergies = category('Allergieën', [nuts, gluten]);
    const settings = category('Medisch', [], [allergies]);
    const notTicked = [nuts, gluten].map(record => RecordCheckboxAnswer.create({ settings: record, selected: false }));

    expect(getRecordAnswerSections(settings, withAnswers(notTicked))[0]!.rows).toMatchObject([{ id: allergies.id, record: null, selected: [] }]);

    const [section] = getRecordAnswerSections(settings, withAnswers([notTicked[0]!]));
    expect(section!.title).toBe('Medisch: Allergieën');
    expect(section!.rows.map(row => [row.label, row.record && !!row.answer])).toEqual([['Noten', true], ['Gluten', false]]);
});
