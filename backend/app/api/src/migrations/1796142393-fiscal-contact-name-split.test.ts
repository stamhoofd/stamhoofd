import { DocumentTemplate, DocumentTemplateFactory } from '@stamhoofd/models';
import {
    FiscalOrganiserField,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { splitFiscalContactNames } from './1796142393-fiscal-contact-name-split.js';

function text(id: string, value: string) {
    return RecordTextAnswer.create({
        settings: RecordSettings.create({ id, type: RecordType.Text }),
        value,
    });
}

async function createTemplate(
    answers: RecordTextAnswer[],
    { year = 2026, type = 'fiscal' }: { year?: number; type?: string } = {},
) {
    const template = await new DocumentTemplateFactory({
        groups: [],
        type,
        year,
    }).createWithoutSave();
    for (const answer of answers) {
        template.settings.fieldAnswers.set(answer.settings.id, answer);
    }
    await template.save();
    return template;
}

async function contactOf(template: DocumentTemplate) {
    const answers = (await DocumentTemplate.getByID(template.id))!.settings.fieldAnswers;
    const value = (id: string) => (answers.get(id) as RecordTextAnswer | undefined)?.value;
    return {
        name: value(FiscalOrganiserField.ContactName),
        firstName: value(FiscalOrganiserField.ContactFirstName),
        lastName: value(FiscalOrganiserField.ContactLastName),
    };
}

describe('Migration.fiscal-contact-name-split', () => {
    test('Splits the name of 2026 on the first space', async () => {
        const template = await createTemplate([
            text(FiscalOrganiserField.ContactName, ' Jane Van den Broeck '),
        ]);

        await splitFiscalContactNames();

        expect(await contactOf(template)).toEqual({
            name: undefined,
            firstName: 'Jane',
            lastName: 'Van den Broeck',
        });
    });

    test('A name without space becomes the first name and leaves the last name empty', async () => {
        const template = await createTemplate([text(FiscalOrganiserField.ContactName, 'Jane')]);

        await splitFiscalContactNames();

        expect(await contactOf(template)).toEqual({
            name: undefined,
            firstName: 'Jane',
            lastName: undefined,
        });
    });

    test('Older years and other types keep the single name', async () => {
        const older = await createTemplate([text(FiscalOrganiserField.ContactName, 'Jane Doe')], {
            year: 2025,
        });
        const participation = await createTemplate(
            [text(FiscalOrganiserField.ContactName, 'Jane Doe')],
            { type: 'participation' },
        );

        await splitFiscalContactNames();

        for (const template of [older, participation]) {
            expect(await contactOf(template)).toEqual({
                name: 'Jane Doe',
                firstName: undefined,
                lastName: undefined,
            });
        }
    });

    test('Names that are already split are kept, and running it again changes nothing', async () => {
        const template = await createTemplate([
            text(FiscalOrganiserField.ContactName, 'Jane Doe'),
            text(FiscalOrganiserField.ContactFirstName, 'John'),
        ]);

        await splitFiscalContactNames();
        await splitFiscalContactNames();

        expect(await contactOf(template)).toEqual({
            name: undefined,
            firstName: 'John',
            lastName: 'Doe',
        });
    });
});
