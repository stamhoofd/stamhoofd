import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { PatchableArray, PatchMap } from '@stamhoofd/common-encoding';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import {
    DocumentTemplate,
    DocumentTemplateFactory,
    OrganizationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import type { PatchAnswers, RecordAnswer } from '@stamhoofd/structures';
import {
    Address,
    DocumentSettings,
    DocumentStatus,
    DocumentTemplatePrivate,
    FiscalOrganiserField,
    RecordCheckboxAnswer,
    Permissions,
    RecordAddressAnswer,
    RecordChoice,
    RecordChooseOneAnswer,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { STExpect } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { PatchDocumentTemplatesEndpoint } from './PatchDocumentTemplatesEndpoint.js';

const endpoint = new PatchDocumentTemplatesEndpoint();
type Body = typeof endpoint extends Endpoint<any, any, infer B, any> ? B : never;

function textAnswer(id: string, value: string) {
    return RecordTextAnswer.create({
        settings: RecordSettings.create({ id, type: RecordType.Text }),
        value,
    });
}

function addressAnswer(street: string) {
    return RecordAddressAnswer.create({
        settings: RecordSettings.create({
            id: FiscalOrganiserField.CompanyAddress,
            type: RecordType.Address,
        }),
        address: Address.create({
            street,
            number: '1',
            postalCode: '9000',
            city: 'Gent',
            country: Country.Belgium,
        }),
    });
}

function deFactoAssociation(selected: boolean) {
    return RecordCheckboxAnswer.create({
        settings: RecordSettings.create({
            id: FiscalOrganiserField.DeFactoAssociation,
            type: RecordType.Checkbox,
        }),
        selected,
    });
}

const companyNumber = textAnswer(FiscalOrganiserField.CompanyNumber, '0123456749');

function certificationType(id: string) {
    return RecordChooseOneAnswer.create({
        settings: RecordSettings.create({ id: 'certification.type', type: RecordType.ChooseOne }),
        selectedChoice: RecordChoice.create({ id }),
    });
}

const organiser = [
    textAnswer(FiscalOrganiserField.CompanyName, 'Jeugdhuis De Kelder vzw'),
    textAnswer(FiscalOrganiserField.CompanyNumber, '0123456749'),
    certificationType('exception'),
];

describe('Endpoint.PatchDocumentTemplatesEndpoint.fiscalOrganiser', () => {
    let organization: Organization;
    let accessToken: string;

    beforeEach(async () => {
        organization = await new OrganizationFactory({}).create();
        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        accessToken = (await SessionService.createSession(admin)).accessToken;
    });

    async function createTemplate({
        status,
        year,
        answers = [],
    }: {
        status: DocumentStatus;
        year: number;
        answers?: RecordAnswer[];
    }) {
        const template = await new DocumentTemplateFactory({
            groups: [],
            organizationId: organization.id,
            type: 'fiscal',
            status,
            year,
        }).createWithoutSave();
        for (const answer of answers) {
            template.settings.fieldAnswers.set(answer.settings.id, answer);
        }
        await template.save();
        return template;
    }

    async function patch(
        template: DocumentTemplate,
        put: AutoEncoderPatchType<DocumentTemplatePrivate>,
    ) {
        const arr: Body = new PatchableArray();
        put.id = template.id;
        arr.addPatch(put);
        const request = Request.buildJson(
            'PATCH',
            '/organization/document-templates',
            organization.getApiHost(),
            arr,
        );
        request.headers.authorization = 'Bearer ' + accessToken;
        const response = await testServer.test(endpoint, request);
        await QueueHandler.awaitAll();
        return response;
    }

    function patchAnswer(template: DocumentTemplate, answer: RecordAnswer) {
        const fieldAnswers = new PatchMap() as PatchAnswers;
        fieldAnswers.set(answer.settings.id, answer);
        return patch(
            template,
            DocumentTemplatePrivate.patch({ settings: DocumentSettings.patch({ fieldAnswers }) }),
        );
    }

    async function reloadAnswer(template: DocumentTemplate, id: string) {
        const reloaded = (await DocumentTemplate.getByID(template.id))!;
        return (reloaded.settings.fieldAnswers.get(id) as RecordTextAnswer | undefined)?.value;
    }

    async function reloadStreet(template: DocumentTemplate) {
        const reloaded = (await DocumentTemplate.getByID(template.id))!;
        const answer = reloaded.settings.fieldAnswers.get(FiscalOrganiserField.CompanyAddress);
        return (answer as RecordAddressAnswer | undefined)?.address?.street;
    }

    describe('the organiser', () => {
        const organiser = [
            textAnswer(FiscalOrganiserField.CompanyName, 'Scouts Gent vzw'),
            companyNumber,
            addressAnswer('Kerkstraat'),
        ];

        test('cannot change its company number on a published template', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Published,
                year: 2025,
                answers: organiser,
            });

            await expect(
                patchAnswer(template, textAnswer(FiscalOrganiserField.CompanyNumber, '0987654321')),
            ).rejects.toThrow(STExpect.errorWithCode('company_number_locked'));
            await expect(
                patchAnswer(template, textAnswer(FiscalOrganiserField.CompanyNumber, '')),
            ).rejects.toThrow(STExpect.errorWithCode('company_number_locked'));

            expect(await reloadAnswer(template, FiscalOrganiserField.CompanyNumber)).toBe(
                '0123456749',
            );
        });

        test('cannot get a company number on a published template without one', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Published,
                year: 2026,
                answers: [organiser[0], organiser[2]],
            });

            await expect(patchAnswer(template, companyNumber)).rejects.toThrow(
                STExpect.errorWithCode('company_number_locked'),
            );
        });

        test('can be saved again unchanged on a published template', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Published,
                year: 2025,
                answers: organiser,
            });

            const response = await patchAnswer(
                template,
                textAnswer(FiscalOrganiserField.CompanyNumber, ' 0123456749 '),
            );
            expect(response.status).toBe(200);
        });

        test('can change its name and address on a published template', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Published,
                year: 2025,
                answers: organiser,
            });

            await patchAnswer(
                template,
                textAnswer(FiscalOrganiserField.CompanyName, 'Scouts Brugge vzw'),
            );
            await patchAnswer(template, addressAnswer('Dorpsstraat'));

            expect(await reloadAnswer(template, FiscalOrganiserField.CompanyName)).toBe(
                'Scouts Brugge vzw',
            );
            expect(await reloadStreet(template)).toBe('Dorpsstraat');
            expect(await reloadAnswer(template, FiscalOrganiserField.CompanyNumber)).toBe(
                '0123456749',
            );
        });

        test('keeps the contact person editable on a published template', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Published,
                year: 2026,
                answers: organiser,
            });

            await patchAnswer(template, textAnswer(FiscalOrganiserField.ContactFirstName, 'John'));

            expect(await reloadAnswer(template, FiscalOrganiserField.ContactFirstName)).toBe(
                'John',
            );
        });

        test('can change its company number on a draft template', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2025,
                answers: organiser,
            });

            await patchAnswer(
                template,
                textAnswer(FiscalOrganiserField.CompanyNumber, '0987654321'),
            );

            expect(await reloadAnswer(template, FiscalOrganiserField.CompanyNumber)).toBe(
                '0987654321',
            );
        });
    });

    describe('a de facto association', () => {
        const save = (template: DocumentTemplate) =>
            patch(
                template,
                DocumentTemplatePrivate.patch({
                    settings: DocumentSettings.patch({ name: 'Fiscale attesten' }),
                }),
            );

        const errorOf = async (promise: Promise<unknown>) => {
            const error = await promise.then(
                () => null,
                (e: unknown) => e,
            );
            expect(error).toMatchObject({
                code: 'invalid_field',
                field: FiscalOrganiserField.CompanyNumber,
            });
            return (error as { human: string }).human;
        };

        test('needs its reference number up to 2025', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2025,
                answers: [deFactoAssociation(true)],
            });

            expect(await errorOf(save(template))).toContain('Vul het refertenummer');

            await patchAnswer(template, textAnswer(FiscalOrganiserField.CompanyNumber, '12345'));
            expect(await reloadAnswer(template, FiscalOrganiserField.CompanyNumber)).toBe('12345');
        });

        test('has no number from 2026', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2026,
                answers: [deFactoAssociation(true), addressAnswer('Kerkstraat')],
            });

            expect(await errorOf(patchAnswer(template, companyNumber))).toContain(
                'Een feitelijke vereniging heeft geen ondernemingsnummer',
            );
            expect(
                await reloadAnswer(template, FiscalOrganiserField.CompanyNumber),
            ).toBeUndefined();
        });

        test('is the only organiser without company number from 2026', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2026,
                answers: [deFactoAssociation(false), addressAnswer('Kerkstraat')],
            });

            expect(await errorOf(save(template))).toContain(
                'Vul het ondernemingsnummer van de organisator in',
            );
        });

        test('cannot change on a published template', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Published,
                year: 2026,
                answers: [deFactoAssociation(true), addressAnswer('Kerkstraat')],
            });

            await expect(patchAnswer(template, deFactoAssociation(false))).rejects.toThrow(
                STExpect.errorWithCode('company_number_locked'),
            );
        });

        test('cannot change on a published template with a reference number', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Published,
                year: 2025,
                answers: [
                    deFactoAssociation(true),
                    textAnswer(FiscalOrganiserField.CompanyNumber, '12345'),
                ],
            });

            await expect(patchAnswer(template, deFactoAssociation(false))).rejects.toThrow(
                STExpect.errorWithCode('company_number_locked'),
            );
        });

        test('follows the company number on a published template from before the checkbox', async () => {
            const withoutNumber = await createTemplate({
                status: DocumentStatus.Published,
                year: 2026,
                answers: [addressAnswer('Kerkstraat')],
            });
            expect((await patchAnswer(withoutNumber, deFactoAssociation(true))).status).toBe(200);

            const withNumber = await createTemplate({
                status: DocumentStatus.Published,
                year: 2026,
                answers: [companyNumber],
            });
            expect((await patchAnswer(withNumber, deFactoAssociation(false))).status).toBe(200);
            await expect(patchAnswer(withNumber, deFactoAssociation(true))).rejects.toThrow(
                STExpect.errorWithCode('company_number_locked'),
            );
        });
    });

    describe('the company number up to income year 2025', () => {
        const publish = (template: DocumentTemplate) =>
            patch(template, DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }));

        test('is required to save a draft', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2025,
                answers: [companyNumber],
            });

            await expect(
                patchAnswer(template, textAnswer(FiscalOrganiserField.CompanyNumber, ' ')),
            ).rejects.toThrow(STExpect.errorWithCode('invalid_field'));
            expect(await reloadAnswer(template, FiscalOrganiserField.CompanyNumber)).toBe(
                '0123456749',
            );
        });

        test('is required to publish', async () => {
            const template = await createTemplate({ status: DocumentStatus.Draft, year: 2025 });

            await expect(publish(template)).rejects.toThrow(
                STExpect.errorWithCode('invalid_field'),
            );
            expect((await DocumentTemplate.getByID(template.id))!.status).toBe(
                DocumentStatus.Draft,
            );
        });

        test('is required to create a template', async () => {
            const template = await new DocumentTemplateFactory({
                groups: [],
                organizationId: organization.id,
                type: 'fiscal',
                status: DocumentStatus.Draft,
                year: 2025,
            }).createWithoutSave();

            const arr: Body = new PatchableArray();
            arr.addPut(template.getPrivateStructure());
            const request = Request.buildJson(
                'PATCH',
                '/organization/document-templates',
                organization.getApiHost(),
                arr,
            );
            request.headers.authorization = 'Bearer ' + accessToken;

            await expect(testServer.test(endpoint, request)).rejects.toThrow(
                STExpect.errorWithCode('invalid_field'),
            );
            expect(await DocumentTemplate.where({ organizationId: organization.id })).toHaveLength(
                0,
            );
        });

        test('is not required from 2026', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2026,
                answers: [
                    textAnswer(FiscalOrganiserField.CompanyName, 'Jeugdhuis De Kelder'),
                    addressAnswer('Kerkstraat'),
                    certificationType('exception'),
                    textAnswer(FiscalOrganiserField.ContactFirstName, 'Jane'),
                    textAnswer(FiscalOrganiserField.ContactLastName, 'Doe'),
                    textAnswer(FiscalOrganiserField.Email, 'jane@example.com'),
                ],
            });

            await publish(template);

            expect((await DocumentTemplate.getByID(template.id))!.status).toBe(
                DocumentStatus.Published,
            );
        });
    });

    describe('the contact person, organiser and certifier from income year 2026', () => {
        const publish = (template: DocumentTemplate) =>
            patch(template, DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }));

        const contact = [
            textAnswer(FiscalOrganiserField.ContactFirstName, 'Jane'),
            textAnswer(FiscalOrganiserField.ContactLastName, 'Doe'),
            textAnswer(FiscalOrganiserField.Email, 'jane@example.com'),
        ];

        test('is required to publish', async () => {
            // Each time one of the first name, last name and email address is missing
            const incomplete = [[], ...contact.map((_, i) => contact.filter((__, j) => j !== i))];
            // The single name field of older years does not count
            incomplete.push([textAnswer(FiscalOrganiserField.ContactName, 'Jane Doe'), contact[2]]);

            for (const answers of incomplete) {
                const template = await createTemplate({
                    status: DocumentStatus.Draft,
                    year: 2026,
                    answers: [...organiser, ...answers],
                });

                await expect(publish(template)).rejects.toThrow(
                    STExpect.errorWithCode('incomplete_fiscal_template'),
                );
                expect((await DocumentTemplate.getByID(template.id))!.status).toBe(
                    DocumentStatus.Draft,
                );
            }
        });

        test('publishes without a phone number', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2026,
                answers: [...organiser, ...contact],
            });

            await publish(template);

            expect((await DocumentTemplate.getByID(template.id))!.status).toBe(
                DocumentStatus.Published,
            );
        });

        test('is not required before 2026, where the XML export asks for it', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2025,
                answers: [companyNumber],
            });

            await publish(template);

            expect((await DocumentTemplate.getByID(template.id))!.status).toBe(
                DocumentStatus.Published,
            );
        });

        test('blocks publishing together with the organiser and certifier, with what to fill in', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2026,
                answers: [
                    ...contact,
                    textAnswer(FiscalOrganiserField.CompanyNumber, '12345'),
                    certificationType('authorities'),
                ],
            });

            const error = await publish(template).catch((e: unknown) => e);

            expect(error).toMatchObject({ code: 'incomplete_fiscal_template' });
            const human = (error as { human: string }).human;
            expect(human).toContain('Vul de naam van de organisator in');
            expect(human).toContain('Het ondernemingsnummer van de organisator klopt niet');
            expect(human).toContain(
                'Vul de naam in van de instantie die de opvang erkent of controleert',
            );
            expect((await DocumentTemplate.getByID(template.id))!.status).toBe(
                DocumentStatus.Draft,
            );
        });
    });
});
