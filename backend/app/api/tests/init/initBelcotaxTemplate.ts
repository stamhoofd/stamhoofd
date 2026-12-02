import { Document, DocumentTemplate, DocumentTemplateFactory } from '@stamhoofd/models';
import {
    RecordAnswer,
    Address,
    DocumentData,
    DocumentStatus,
    FiscalOrganiserField,
    RecordAddressAnswer,
    RecordChoice,
    RecordChooseOneAnswer,
    RecordDateAnswer,
    RecordPriceAnswer,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';

import { BelcotaxDocumentStateService } from '../../src/services/belcotax/BelcotaxDocumentStateService.js';
import { belcotaxCompanyNumber } from './initBelcotax.js';

export const belcotaxAddress = Address.create({
    street: 'Kerkstraat',
    number: '1',
    postalCode: '9000',
    city: 'Gent',
    country: Country.Belgium,
});

type AnswerValue = string | Date | number | Address | RecordChoice;

export function belcotaxAnswers(values: Record<string, AnswerValue>): Map<string, RecordAnswer> {
    const map = new Map<string, RecordAnswer>();
    for (const [id, value] of Object.entries(values)) {
        if (value instanceof Address) {
            map.set(
                id,
                RecordAddressAnswer.create({
                    settings: RecordSettings.create({ id, type: RecordType.Address }),
                    address: value,
                }),
            );
        } else if (value instanceof Date) {
            map.set(
                id,
                RecordDateAnswer.create({
                    settings: RecordSettings.create({ id, type: RecordType.Date }),
                    dateValue: value,
                }),
            );
        } else if (value instanceof RecordChoice) {
            map.set(
                id,
                RecordChooseOneAnswer.create({
                    settings: RecordSettings.create({ id, type: RecordType.ChooseOne }),
                    selectedChoice: value,
                }),
            );
        } else if (typeof value === 'number') {
            map.set(
                id,
                RecordPriceAnswer.create({
                    settings: RecordSettings.create({ id, type: RecordType.Price }),
                    value,
                }),
            );
        } else {
            map.set(
                id,
                RecordTextAnswer.create({
                    settings: RecordSettings.create({ id, type: RecordType.Text }),
                    value,
                }),
            );
        }
    }
    return map;
}

export const belcotaxOrganiserAnswers: Record<string, AnswerValue> = {
    [FiscalOrganiserField.CompanyName]: 'Jeugdhuis De Kelder vzw',
    [FiscalOrganiserField.CompanyNumber]: belcotaxCompanyNumber,
    [FiscalOrganiserField.CompanyAddress]: belcotaxAddress,
    [FiscalOrganiserField.ContactFirstName]: 'Els',
    [FiscalOrganiserField.ContactLastName]: 'Wouters',
    [FiscalOrganiserField.Phone]: '0470 12 34 56',
    [FiscalOrganiserField.Email]: 'els@dekelder.be',
    'certification.type': RecordChoice.create({ id: 'authorities' }),
    'certification.name': 'Stad Gent',
    'certification.companyNumber': '0207451227',
    'certification.address': belcotaxAddress,
};

export const belcotaxDocumentAnswers: Record<string, AnswerValue> = {
    'debtor.firstName': 'An',
    'debtor.lastName': 'Claes',
    'debtor.nationalRegisterNumber': '85.07.30-033.28',
    'debtor.address': belcotaxAddress,
    'member.firstName': 'Noah',
    'member.lastName': 'Claes',
    'member.nationalRegisterNumber': '18.05.05-123.72',
    'member.birthDay': new Date(2018, 4, 5),
    'member.address': belcotaxAddress,
    'registration.startDate': new Date(2026, 6, 1),
    'registration.endDate': new Date(2026, 6, 5),
    'registration.price': 75_0000,
};

/**
 * A fiscal template of 2026 without groups, so its documents only change when a test changes them
 */
export async function createBelcotaxTemplate(
    organizationId: string,
    {
        status = DocumentStatus.Published,
        organiser = belcotaxOrganiserAnswers,
    }: { status?: DocumentStatus; organiser?: Record<string, AnswerValue> } = {},
) {
    const template = await new DocumentTemplateFactory({
        organizationId,
        type: 'fiscal',
        groups: [],
        year: 2026,
        updatesEnabled: false,
        status,
    }).create();
    template.settings.name = 'Kamp 2026';
    template.settings.fieldAnswers = belcotaxAnswers(organiser);
    await template.save();
    return template;
}

/**
 * Like the documents the template builds: the answers of the template followed by those of the document
 */
export async function createBelcotaxDocument(
    template: DocumentTemplate,
    answers: Record<string, AnswerValue | null> = {},
) {
    const values = { ...belcotaxDocumentAnswers, ...answers };
    // A document has an answer for every field of the template, also an empty one
    const emptyAnswers = template.privateSettings.templateDefinition.documentFieldCategories
        .flatMap((c) => c.getAllRecords())
        .map((settings) => [settings.id, RecordAnswer.createDefaultAnswer(settings)] as const);

    const document = new Document();
    document.organizationId = template.organizationId;
    document.templateId = template.id;
    document.data = DocumentData.create({
        name: 'Fiscaal attest 2026',
        fieldAnswers: new Map([
            ...emptyAnswers,
            ...template.settings.fieldAnswers,
            ...belcotaxAnswers(
                Object.fromEntries(
                    Object.entries(values).filter(
                        (entry): entry is [string, AnswerValue] => entry[1] !== null,
                    ),
                ),
            ),
        ]),
    });
    document.status = template.areAnswersComplete(document.data.fieldAnswers)
        ? template.status
        : DocumentStatus.MissingData;
    await document.save();
    return document;
}

/**
 * The hash of the fiche Belcotax should have for the document as it is in the database now
 */
export async function getBelcotaxExpectedHash(document: Document) {
    const reloaded = (await Document.getByID(document.id))!;
    const template = (await DocumentTemplate.getByID(reloaded.templateId))!;
    const hashes = BelcotaxDocumentStateService.getExpectedHashes(template, [reloaded]);
    return hashes.get(reloaded.id) ?? null;
}

/**
 * Of the document as it is in the database now. Null when Belcotax has nothing and should have nothing for it.
 */
export async function isBelcotaxUpToDate(document: Document) {
    const reloaded = (await Document.getByID(document.id))!;
    return (
        (await BelcotaxDocumentStateService.getStates([reloaded])).get(reloaded.id)?.upToDate ??
        null
    );
}
