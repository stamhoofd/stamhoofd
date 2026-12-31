import { logs } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { SimpleError } from '@stamhoofd/common-errors';
import {
    Document,
    DocumentTemplate,
    DocumentTemplateFactory,
    Organization,
    OrganizationFactory,
} from '@stamhoofd/models';
import { render } from '@stamhoofd/models/helpers/Handlebars.js';
import type { RecordAnswer } from '@stamhoofd/structures';
import {
    Address,
    Company,
    DocumentData,
    DocumentPrivateSettings,
    DocumentSettings,
    DocumentStatus,
    File,
    Image,
    OrganizationMetaData,
    PlatformConfig,
    RecordAddressAnswer,
    Platform as PlatformStruct,
    RecordCheckboxAnswer,
    RecordDateAnswer,
    RecordPriceAnswer,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
    FiscalOrganiserField,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';
import { DocumentRenderService } from './DocumentRenderService.js';

const emit = vi.fn<(record: LogRecord) => void>();

beforeAll(() => {
    logs.setGlobalLoggerProvider({ getLogger: () => ({ emit, enabled: () => true }) });
});

beforeEach(() => {
    emit.mockClear();
});

afterAll(() => {
    logs.disable();
});

function createImage(id: string) {
    return Image.create({
        id,
        source: new File({
            id,
            server: 'https://files.example.com',
            path: id + '.png',
            size: 100,
        }),
    });
}

/**
 * An organization that is not saved in the database: enough to build a context with.
 */
function createOrganization(
    meta?: Partial<{ horizontalLogo: Image | null; squareLogo: Image | null }>,
) {
    const organization = new Organization();
    organization.name = 'Test organization';
    organization.meta = OrganizationMetaData.create({
        horizontalLogo: meta?.horizontalLogo ?? null,
        squareLogo: meta?.squareLogo ?? null,
    });
    organization.address = Address.create({
        street: 'Demostraat',
        number: '12',
        city: 'Gent',
        postalCode: '9000',
        country: Country.Belgium,
    });
    return organization;
}

function createTemplate() {
    const template = new DocumentTemplate();
    template.settings = DocumentSettings.create({});
    template.privateSettings = DocumentPrivateSettings.create({});
    return template;
}

function createDocument() {
    const document = new Document();
    document.data = DocumentData.create({ name: 'Test document' });
    return document;
}

function createPlatform(
    config: Partial<{
        logoDocuments: Image | null;
        horizontalLogo: Image | null;
        squareLogo: Image | null;
    }>,
) {
    return PlatformStruct.create({
        config: PlatformConfig.create({
            logoDocuments: config.logoDocuments ?? null,
            horizontalLogo: config.horizontalLogo ?? null,
            squareLogo: config.squareLogo ?? null,
        }),
    });
}

/**
 * An answer that cannot be mapped onto the context object, so building the context throws.
 */
function createInvalidFieldAnswers() {
    return new Map([
        [
            '',
            RecordTextAnswer.create({
                settings: RecordSettings.create({ id: '', type: RecordType.Text }),
                value: 'Some value',
            }),
        ],
    ]);
}

function createFieldAnswers(id: string) {
    return new Map([
        [
            id,
            RecordTextAnswer.create({
                settings: RecordSettings.create({ id, type: RecordType.Text }),
                value: 'polluted',
            }),
        ],
    ]);
}

const prototypePollutionIds = [
    '__proto__.polluted',
    'registration.__proto__.polluted',
    'constructor.prototype.polluted',
    '__proto__',
];

const xmlExport =
    '<documents>{{#each documents}}<document>{{{this.number}}}</document>{{/each}}</documents>';

/**
 * The day price row of the participation template (templates/participation.html in the dashboard).
 */
const dayPriceTemplate =
    '{{#if (and registration.showDayPrice (coalesce registration.price registration.priceOriginal 0)) }}' +
    'Bedrag per dag: {{ formatPrice (div (coalesce registration.price registration.priceOriginal 0) (coalesce registration.days (days registration.startDate registration.endDate))) round=true }}' +
    '{{/if}}';

function createParticipationDocument(answers: {
    showDayPrice: boolean;
    price?: number | null;
    priceOriginal?: number | null;
    startDate?: Date;
    endDate?: Date;
}) {
    const settingsFor = (id: string, type: RecordType) => RecordSettings.create({ id, type });

    const fieldAnswers = new Map<string, RecordAnswer>([
        [
            'registration.showDayPrice',
            RecordCheckboxAnswer.create({
                settings: settingsFor('registration.showDayPrice', RecordType.Checkbox),
                selected: answers.showDayPrice,
            }),
        ],
        [
            'registration.price',
            RecordPriceAnswer.create({
                settings: settingsFor('registration.price', RecordType.Price),
                value: answers.price ?? null,
            }),
        ],
        [
            'registration.priceOriginal',
            RecordPriceAnswer.create({
                settings: settingsFor('registration.priceOriginal', RecordType.Price),
                value: answers.priceOriginal ?? null,
            }),
        ],
        [
            'registration.startDate',
            RecordDateAnswer.create({
                settings: settingsFor('registration.startDate', RecordType.Date),
                dateValue: answers.startDate ?? new Date(2024, 6, 1),
            }),
        ],
        [
            'registration.endDate',
            RecordDateAnswer.create({
                settings: settingsFor('registration.endDate', RecordType.Date),
                dateValue: answers.endDate ?? new Date(2024, 6, 7),
            }),
        ],
    ]);

    const document = createDocument();
    document.data.fieldAnswers = fieldAnswers;
    return document;
}

async function renderDayPrice(answers: Parameters<typeof createParticipationDocument>[0]) {
    const context = DocumentRenderService.buildDocumentContext(
        createParticipationDocument(answers),
        createTemplate(),
        createOrganization(),
        createPlatform({}),
    );
    return await render(dayPriceTemplate, context);
}

/**
 * Builds a locked template: a locked template makes buildAll return the documents unchanged, so the
 * numbers set up here are exactly what the renumbering logic gets to see.
 */
async function createTemplateWithDocuments(
    numbers: number[],
    options?: { xmlExport?: string | null; lockDocuments?: boolean },
) {
    const template = await new DocumentTemplateFactory({
        groups: [],
        status: DocumentStatus.Published,
    }).createWithoutSave();

    template.privateSettings.templateDefinition.xmlExport =
        options?.xmlExport === undefined ? xmlExport : options.xmlExport;
    await template.save();

    const documents: Document[] = [];
    for (const number of numbers) {
        const document = new Document();
        document.organizationId = template.organizationId;
        document.templateId = template.id;
        document.status = DocumentStatus.Published;
        document.number = number;
        document.data = DocumentData.create({ name: 'Test document' });
        await document.save();

        if (options?.lockDocuments) {
            document.isLocked = true;
            await document.save({ forceSave: true });
        }
        documents.push(document);
    }

    // Lock last: a locked template can no longer be saved normally
    template.isLocked = true;
    await template.save({ forceSave: true });

    const organization = (await Organization.getByID(template.organizationId))!;
    return { template, organization, documents };
}

describe('DocumentRenderService', () => {
    describe('buildDocumentContext', () => {
        test('The platform logo falls back from logoDocuments to horizontalLogo to squareLogo', () => {
            const logoDocuments = createImage('logo-documents');
            const horizontalLogo = createImage('horizontal-logo');
            const squareLogo = createImage('square-logo');

            const organization = createOrganization();
            const document = createDocument();

            const all = DocumentRenderService.buildDocumentContext(
                document,
                createTemplate(),
                organization,
                createPlatform({ logoDocuments, horizontalLogo, squareLogo }),
            );
            expect(all['platform'].logo.id).toBe(logoDocuments.id);
            expect(all['logo'].id).toBe(logoDocuments.id);

            const withoutDocumentsLogo = DocumentRenderService.buildDocumentContext(
                document,
                createTemplate(),
                organization,
                createPlatform({ horizontalLogo, squareLogo }),
            );
            expect(withoutDocumentsLogo['platform'].logo.id).toBe(horizontalLogo.id);
            expect(withoutDocumentsLogo['logo'].id).toBe(horizontalLogo.id);

            const onlySquareLogo = DocumentRenderService.buildDocumentContext(
                document,
                createTemplate(),
                organization,
                createPlatform({ squareLogo }),
            );
            expect(onlySquareLogo['platform'].logo.id).toBe(squareLogo.id);
            expect(onlySquareLogo['logo'].id).toBe(squareLogo.id);
        });

        test('No logo is added to the context when the platform and the organization have none', () => {
            const context = DocumentRenderService.buildDocumentContext(
                createDocument(),
                createTemplate(),
                createOrganization(),
                createPlatform({}),
            );

            expect(context['platform']).toBeUndefined();
            expect(context['logo']).toBeUndefined();
            expect(context['organization'].logo).toBeUndefined();
        });

        test('The organization logo takes precedence over the platform logo', () => {
            const platformLogo = createImage('logo-documents');
            const organizationLogo = createImage('organization-horizontal-logo');

            const organization = createOrganization({ horizontalLogo: organizationLogo });
            const context = DocumentRenderService.buildDocumentContext(
                createDocument(),
                createTemplate(),
                organization,
                createPlatform({ logoDocuments: platformLogo }),
            );

            expect(context['logo'].id).toBe(organizationLogo.id);
            expect(context['organization'].logo.id).toBe(organizationLogo.id);

            // The platform logo remains available separately
            expect(context['platform'].logo.id).toBe(platformLogo.id);
        });

        test.each(prototypePollutionIds)(
            'A field id %s cannot write to the prototype chain',
            (id) => {
                const document = createDocument();
                document.data.fieldAnswers = createFieldAnswers(id);

                expect(() =>
                    DocumentRenderService.buildDocumentContext(
                        document,
                        createTemplate(),
                        createOrganization(),
                        createPlatform({}),
                    ),
                ).toThrow('Invalid field id');
                expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
            },
        );

        test('A field id matching an inherited property creates an own property', () => {
            const document = createDocument();
            document.data.fieldAnswers = createFieldAnswers('toString.value');

            const context = DocumentRenderService.buildDocumentContext(
                document,
                createTemplate(),
                createOrganization(),
                createPlatform({}),
            );

            expect(context['toString']).toEqual({ value: 'polluted' });
            expect(Object.prototype.toString).toBeTypeOf('function');
        });
    });

    describe('day price', () => {
        // 1 July until 7 July are 7 days, so €25 is rounded to €3,57 per day
        const dayPriceOf25 = 'Bedrag per dag: ' + Formatter.price(3_5700);

        test('It divides the price by the amount of days, both start and end date included', async () => {
            await expect(renderDayPrice({ showDayPrice: true, price: 25_0000 })).resolves.toBe(
                dayPriceOf25,
            );
        });

        test('It uses the original price when the price itself is hidden on the document', async () => {
            await expect(
                renderDayPrice({ showDayPrice: true, price: null, priceOriginal: 25_0000 }),
            ).resolves.toBe(dayPriceOf25);
        });

        test('It prefers the price of the document over the original price', async () => {
            await expect(
                renderDayPrice({ showDayPrice: true, price: 14_0000, priceOriginal: 25_0000 }),
            ).resolves.toBe('Bedrag per dag: ' + Formatter.price(2_0000));
        });

        test('It is left out when the checkbox is not selected', async () => {
            await expect(renderDayPrice({ showDayPrice: false, price: 25_0000 })).resolves.toBe('');
        });

        test('It is left out when no price is known', async () => {
            await expect(
                renderDayPrice({ showDayPrice: true, price: null, priceOriginal: null }),
            ).resolves.toBe('');
        });
    });

    describe('getRenderedHtml', () => {
        test('It returns null and logs when building the context fails', async () => {
            const template = await new DocumentTemplateFactory({ groups: [] }).create();

            const document = createDocument();
            document.templateId = template.id;
            document.organizationId = template.organizationId;
            document.data.fieldAnswers = createInvalidFieldAnswers();

            await expect(
                DocumentRenderService.getRenderedHtml(document, createOrganization()),
            ).resolves.toBeNull();
            expect(emit).toHaveBeenCalledWith(
                expect.objectContaining({
                    eventName: 'exception.reported',
                    body: 'Failed to render document HTML',
                    attributes: expect.objectContaining({
                        'exception.boundary': 'backend.document.render_html',
                        errorType: expect.any(String),
                    }),
                }),
            );
        });

        test('It returns null when the template no longer exists', async () => {
            const document = createDocument();
            document.templateId = '00000000-0000-4000-8000-000000000000';

            await expect(
                DocumentRenderService.getRenderedHtml(document, createOrganization()),
            ).resolves.toBeNull();
        });
    });

    describe('organiser', () => {
        const organiserHtml =
            '{{organization.companyName}}|{{organization.companyNumber}}|{{organization.companyAddress.city}}';

        async function createOrganizationWithCompany() {
            const organization = await new OrganizationFactory({}).create();
            organization.meta.companies = [
                Company.create({
                    name: 'Scouts vzw',
                    companyNumber: '0123456749',
                    address: Address.create({
                        street: 'Kerkstraat',
                        number: '1',
                        postalCode: '9000',
                        city: 'Gent',
                        country: Country.Belgium,
                    }),
                }),
            ];
            await organization.save();
            return organization;
        }

        async function createTemplate(
            organization: Organization,
            options: { type: string; isLocked?: boolean; answers?: boolean },
        ) {
            const template = await new DocumentTemplateFactory({
                groups: [],
                organizationId: organization.id,
                type: options.type,
                isLocked: options.isLocked,
            }).createWithoutSave();
            template.html = organiserHtml;
            if (options.answers) {
                for (const answer of [
                    RecordTextAnswer.create({
                        settings: RecordSettings.create({
                            id: FiscalOrganiserField.CompanyName,
                            type: RecordType.Text,
                        }),
                        value: 'Scouts Sint-Jan',
                    }),
                    RecordTextAnswer.create({
                        settings: RecordSettings.create({
                            id: FiscalOrganiserField.CompanyNumber,
                            type: RecordType.Text,
                        }),
                        value: '0987654321',
                    }),
                    RecordAddressAnswer.create({
                        settings: RecordSettings.create({
                            id: FiscalOrganiserField.CompanyAddress,
                            type: RecordType.Address,
                        }),
                        address: Address.create({
                            street: 'Dorpstraat',
                            number: '2',
                            postalCode: '2000',
                            city: 'Antwerpen',
                            country: Country.Belgium,
                        }),
                    }),
                ]) {
                    template.settings.fieldAnswers.set(answer.settings.id, answer);
                }
            }
            await template.save();
            if (options.isLocked) {
                template.isLocked = true;
                await template.save({ forceSave: true });
            }

            // Built before the template had its answers: the document has no copy of them
            const document = createDocument();
            document.templateId = template.id;
            document.organizationId = organization.id;
            return document;
        }

        async function changeCompany(organization: Organization) {
            organization.meta.companies[0].name = 'Renamed vzw';
            organization.meta.companies[0].companyNumber = '0111111111';
            organization.meta.companies[0].address!.city = 'Brugge';
            await organization.save();
        }

        test('A fiscal certificate only shows the organiser of its template', async () => {
            const organization = await createOrganizationWithCompany();
            const document = await createTemplate(organization, { type: 'fiscal', answers: true });

            await expect(
                DocumentRenderService.getRenderedHtml(document, organization),
            ).resolves.toBe('Scouts Sint-Jan|0987654321|Antwerpen');

            await changeCompany(organization);
            await expect(
                DocumentRenderService.getRenderedHtml(document, organization),
            ).resolves.toBe('Scouts Sint-Jan|0987654321|Antwerpen');
        });

        test('A fiscal certificate does not fall back to the organization settings', async () => {
            const organization = await createOrganizationWithCompany();
            const document = await createTemplate(organization, { type: 'fiscal' });

            await expect(
                DocumentRenderService.getRenderedHtml(document, organization),
            ).resolves.toBe('||');
        });

        test('Locked templates and other types still use the organization settings', async () => {
            const organization = await createOrganizationWithCompany();
            const locked = await createTemplate(organization, { type: 'fiscal', isLocked: true });
            const participation = await createTemplate(organization, { type: 'participation' });

            for (const document of [locked, participation]) {
                await expect(
                    DocumentRenderService.getRenderedHtml(document, organization),
                ).resolves.toBe('Scouts vzw|0123456749|Gent');
            }
        });

        test('A custom layout can still print the full name of the contact person', async () => {
            const organization = await createOrganizationWithCompany();
            const document = await createTemplate(organization, { type: 'fiscal' });
            const template = (await DocumentTemplate.getByID(document.templateId))!;
            template.html = '{{organization.contactName}}';
            const textAnswer = (id: string, value: string) =>
                RecordTextAnswer.create({
                    settings: RecordSettings.create({ id, type: RecordType.Text }),
                    value,
                });
            for (const answer of [
                textAnswer(FiscalOrganiserField.ContactFirstName, 'Els'),
                textAnswer(FiscalOrganiserField.ContactLastName, 'Van den Berg'),
            ]) {
                template.settings.fieldAnswers.set(answer.settings.id, answer);
            }
            await template.save();

            await expect(
                DocumentRenderService.getRenderedHtml(document, organization),
            ).resolves.toBe('Els Van den Berg');

            // Built before the name was split and changed
            document.data.fieldAnswers.set(
                FiscalOrganiserField.ContactName,
                textAnswer(FiscalOrganiserField.ContactName, 'Jan Peeters'),
            );
            await expect(
                DocumentRenderService.getRenderedHtml(document, organization),
            ).resolves.toBe('Els Van den Berg');
        });
    });

    describe('getRenderedXml', () => {
        test('The XML export of years before 2026 still uses the single contact name', async () => {
            const template = await new DocumentTemplateFactory({
                groups: [],
                type: 'fiscal',
                year: 2025,
            }).createWithoutSave();
            template.privateSettings.templateDefinition.xmlExport =
                '<contact>{{organization.contactName}}</contact>';
            template.settings.fieldAnswers.set(
                FiscalOrganiserField.ContactName,
                RecordTextAnswer.create({
                    settings: RecordSettings.create({
                        id: FiscalOrganiserField.ContactName,
                        type: RecordType.Text,
                    }),
                    value: 'Jane Doe',
                }),
            );
            await template.save();
            const organization = (await Organization.getByID(template.organizationId))!;

            await expect(
                DocumentRenderService.getRenderedXml(template, organization),
            ).resolves.toBe('<contact>Jane Doe</contact>');
        });

        test('It renumbers the published documents to be strictly increasing and saves them', async () => {
            const { template, organization, documents } = await createTemplateWithDocuments([
                1, 3, 7,
            ]);

            const xml = await DocumentRenderService.getRenderedXml(template, organization);

            expect(xml).toBe(
                '<documents><document>1</document><document>2</document><document>3</document></documents>',
            );

            // The gaps are closed in the database too
            for (const [index, document] of documents.entries()) {
                const reloaded = await Document.getByID(document.id);
                expect(reloaded!.number).toBe(index + 1);
            }
        });

        test('It rethrows a SimpleError instead of swallowing it', async () => {
            // A locked document cannot be renumbered: saving it throws a SimpleError
            const { template, organization } = await createTemplateWithDocuments([2], {
                lockDocuments: true,
            });

            const error = await DocumentRenderService.getRenderedXml(template, organization).then(
                () => null,
                (e: unknown) => e,
            );

            expect(error).toBeInstanceOf(SimpleError);
            expect((error as SimpleError).code).toBe('locked');
        });

        test('It returns null and logs for any other error', async () => {
            const { template, organization } = await createTemplateWithDocuments([1]);

            template.settings.fieldAnswers = createInvalidFieldAnswers();

            await expect(
                DocumentRenderService.getRenderedXml(template, organization),
            ).resolves.toBeNull();
            expect(emit).toHaveBeenCalledWith(
                expect.objectContaining({
                    eventName: 'exception.reported',
                    body: 'Failed to render document XML',
                    attributes: expect.objectContaining({
                        'exception.boundary': 'backend.document.render_xml',
                        errorType: expect.any(String),
                    }),
                }),
            );
        });

        test('A template field id cannot write to the prototype chain', async () => {
            const { template, organization } = await createTemplateWithDocuments([1]);
            template.settings.fieldAnswers = createFieldAnswers('__proto__.polluted');

            await expect(
                DocumentRenderService.getRenderedXml(template, organization),
            ).resolves.toBeNull();
            expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
        });

        test('It returns null without building anything when the template has no xml export', async () => {
            const { template, organization, documents } = await createTemplateWithDocuments([2], {
                xmlExport: null,
            });

            await expect(
                DocumentRenderService.getRenderedXml(template, organization),
            ).resolves.toBeNull();

            // No renumbering happened
            expect((await Document.getByID(documents[0]!.id))!.number).toBe(2);
        });
    });
});
