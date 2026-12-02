import type { Organization } from '@stamhoofd/models';
import { DocumentTemplate, DocumentTemplateFactory, OrganizationFactory } from '@stamhoofd/models';
import {
    Address,
    Company,
    FiscalOrganiserField,
    RecordAddressAnswer,
    RecordCheckboxAnswer,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { copyFiscalOrganiserToTemplates } from './1796142392-fiscal-organiser-on-template.js';

const companyAddress = Address.create({
    street: 'Kerkstraat',
    number: '1',
    postalCode: '9000',
    city: 'Gent',
    country: Country.Belgium,
});

async function createOrganization(company: Company | null) {
    const organization = await new OrganizationFactory({}).create();
    organization.meta.companies = company ? [company] : [];
    await organization.save();
    return organization;
}

async function createTemplate(
    organization: Organization,
    options: {
        type?: string;
        isLocked?: boolean;
        answers?: (RecordTextAnswer | RecordAddressAnswer | RecordCheckboxAnswer)[];
    } = {},
) {
    const template = await new DocumentTemplateFactory({
        groups: [],
        organizationId: organization.id,
        type: options.type ?? 'fiscal',
        isLocked: options.isLocked,
    }).createWithoutSave();
    template.html = '{{organization.name}} {{organization.address.city}}';
    template.privateSettings.templateDefinition.xmlExport =
        '<naam>{{organization.name}}</naam><gemeente>{{organization.address.city}}</gemeente><contact>{{organization.contactName}}</contact>';
    for (const answer of options.answers ?? []) {
        template.settings.fieldAnswers.set(answer.settings.id, answer);
    }
    await template.save();
    if (options.isLocked) {
        template.isLocked = true;
        await template.save({ forceSave: true });
    }
    return template;
}

function text(id: string, value: string | null) {
    return RecordTextAnswer.create({
        settings: RecordSettings.create({ id, type: RecordType.Text }),
        value,
    });
}

async function reload(template: DocumentTemplate) {
    const reloaded = (await DocumentTemplate.getByID(template.id))!;
    const answers = reloaded.settings.fieldAnswers;
    const address = answers.get(FiscalOrganiserField.CompanyAddress);
    return {
        template: reloaded,
        companyName: (answers.get(FiscalOrganiserField.CompanyName) as RecordTextAnswer | undefined)
            ?.value,
        companyNumber: (
            answers.get(FiscalOrganiserField.CompanyNumber) as RecordTextAnswer | undefined
        )?.value,
        city: address instanceof RecordAddressAnswer ? address.address?.city : undefined,
    };
}

describe('Seed.fiscal-organiser-on-template', () => {
    test('Missing answers get what the fallback to the organization settings rendered', async () => {
        const organization = await createOrganization(
            Company.create({
                name: 'Scouts vzw',
                companyNumber: '0123456749',
                address: companyAddress,
            }),
        );
        const template = await createTemplate(organization);

        await copyFiscalOrganiserToTemplates();

        const result = await reload(template);
        expect(result.companyName).toBe('Scouts vzw');
        expect(result.companyNumber).toBe('0123456749');
        expect(result.city).toBe('Gent');
        expect(result.template.html).toBe(
            '{{organization.companyName}} {{organization.companyAddress.city}}',
        );
        expect(result.template.privateSettings.templateDefinition.xmlExport).toBe(
            '<naam>{{organization.companyName}}</naam><gemeente>{{organization.companyAddress.city}}</gemeente><contact>{{organization.contactName}}</contact>',
        );
    });

    test('Without a company it uses the name and address of the organization', async () => {
        const organization = await createOrganization(null);
        const template = await createTemplate(organization);

        await copyFiscalOrganiserToTemplates();

        const result = await reload(template);
        expect(result.companyName).toBe(organization.name);
        expect(result.companyNumber).toBeUndefined();
        expect(result.city).toBe(organization.address.city);
    });

    test('Existing answers are left alone, also when they are empty', async () => {
        const organization = await createOrganization(
            Company.create({
                name: 'Scouts vzw',
                companyNumber: '0123456749',
                address: companyAddress,
            }),
        );
        const template = await createTemplate(organization, {
            answers: [
                text(FiscalOrganiserField.CompanyName, 'Scouts Sint-Jan'),
                // An empty answer was rendered empty, the fallback did not apply to it
                text(FiscalOrganiserField.CompanyNumber, ''),
            ],
        });

        await copyFiscalOrganiserToTemplates();

        const result = await reload(template);
        expect(result.companyName).toBe('Scouts Sint-Jan');
        expect(result.companyNumber).toBe('');
        expect(result.city).toBe('Gent');
    });

    test('An organiser stored in the old fields is kept', async () => {
        const organization = await createOrganization(
            Company.create({
                name: 'Scouts vzw',
                companyNumber: '0123456749',
                address: companyAddress,
            }),
        );
        const template = await createTemplate(organization, {
            answers: [
                text('organization.name', 'Scouts Gent'),
                RecordAddressAnswer.create({
                    settings: RecordSettings.create({
                        id: 'organization.address',
                        type: RecordType.Address,
                    }),
                    address: companyAddress.patch({ city: 'Aalst' }),
                }),
            ],
        });

        await copyFiscalOrganiserToTemplates();

        const result = await reload(template);
        expect(result.companyName).toBe('Scouts Gent');
        expect(result.city).toBe('Aalst');
    });

    test('A template saved as a de facto association gets no company number', async () => {
        const organization = await createOrganization(
            Company.create({
                name: 'Scouts vzw',
                companyNumber: '0123456749',
                address: companyAddress,
            }),
        );
        const template = await createTemplate(organization, {
            answers: [
                RecordCheckboxAnswer.create({
                    settings: RecordSettings.create({
                        id: FiscalOrganiserField.DeFactoAssociation,
                        type: RecordType.Checkbox,
                    }),
                    selected: true,
                }),
            ],
        });

        await copyFiscalOrganiserToTemplates();

        const result = await reload(template);
        expect(result.companyNumber).toBeUndefined();
        expect(result.companyName).toBe('Scouts vzw');
    });

    test('Running it again changes nothing', async () => {
        const organization = await createOrganization(
            Company.create({
                name: 'Scouts vzw',
                companyNumber: '0123456749',
                address: companyAddress,
            }),
        );
        const template = await createTemplate(organization);

        await copyFiscalOrganiserToTemplates();
        const first = await reload(template);

        organization.meta.companies[0].name = 'Renamed vzw';
        await organization.save();
        await copyFiscalOrganiserToTemplates();
        const second = await reload(template);

        expect(second.companyName).toBe('Scouts vzw');
        expect(second.template.html).toBe(first.template.html);
        expect(second.template.privateSettings.templateDefinition.xmlExport).toBe(
            first.template.privateSettings.templateDefinition.xmlExport,
        );
    });

    test('Locked templates and other types are skipped', async () => {
        const organization = await createOrganization(
            Company.create({
                name: 'Scouts vzw',
                companyNumber: '0123456749',
                address: companyAddress,
            }),
        );
        const locked = await createTemplate(organization, { isLocked: true });
        const participation = await createTemplate(organization, { type: 'participation' });

        await copyFiscalOrganiserToTemplates();

        for (const template of [locked, participation]) {
            const result = await reload(template);
            expect(result.companyName).toBeUndefined();
            expect(result.template.html).toBe(
                '{{organization.name}} {{organization.address.city}}',
            );
        }
    });
});
