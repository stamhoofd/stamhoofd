import type { RecordAnswer } from '@stamhoofd/structures';
import {
    Address,
    FiscalOrganiserField,
    RecordAddressAnswer,
    RecordChoice,
    RecordChooseOneAnswer,
    RecordDateAnswer,
    RecordIntegerAnswer,
    RecordPriceAnswer,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
    TranslatedString,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';

import type { BelcotaxDocumentInput, BelcotaxTemplateInput } from './BelcotaxJsonlService.js';
import { BelcotaxJsonlService } from './BelcotaxJsonlService.js';
import { BelcotaxSchemas } from './BelcotaxSchemas.js';

type AddressData = {
    street: string;
    number: string;
    postalCode: string;
    city: string;
    country: Country;
};

const address: AddressData = {
    street: 'Kerkstraat',
    number: '1',
    postalCode: '9000',
    city: 'Gent',
    country: Country.Belgium,
};

function text(id: string, value: string | null) {
    return RecordTextAnswer.create({
        settings: RecordSettings.create({ id, type: RecordType.Text }),
        value,
    });
}

function addressAnswer(id: string, value: AddressData | null) {
    return RecordAddressAnswer.create({
        settings: RecordSettings.create({ id, type: RecordType.Address }),
        address: value ? Address.create(value) : null,
    });
}

function date(id: string, value: Date | null) {
    return RecordDateAnswer.create({
        settings: RecordSettings.create({ id, type: RecordType.Date }),
        dateValue: value,
    });
}

function price(id: string, value: number | null) {
    return RecordPriceAnswer.create({
        settings: RecordSettings.create({ id, type: RecordType.Price }),
        value,
    });
}

function choice(id: string, choiceId: string | null) {
    return RecordChooseOneAnswer.create({
        settings: RecordSettings.create({ id, type: RecordType.ChooseOne }),
        selectedChoice: choiceId
            ? RecordChoice.create({ id: choiceId, name: TranslatedString.create(choiceId) })
            : null,
    });
}

function toMap(answers: RecordAnswer[], overrides: RecordAnswer[] = []) {
    const map = new Map<string, RecordAnswer>();
    for (const answer of [...answers, ...overrides]) {
        map.set(answer.settings.id, answer);
    }
    return map;
}

function createTemplate(overrides: RecordAnswer[] = []): BelcotaxTemplateInput {
    return {
        id: 'template-1',
        year: 2026,
        fieldAnswers: toMap(
            [
                text(FiscalOrganiserField.CompanyName, 'Jeugdhuis De Kelder vzw'),
                text(FiscalOrganiserField.CompanyNumber, '0123.456.749'),
                addressAnswer(FiscalOrganiserField.CompanyAddress, address),
                text(FiscalOrganiserField.ContactFirstName, 'Els'),
                text(FiscalOrganiserField.ContactLastName, 'Wouters'),
                text(FiscalOrganiserField.Email, 'els@dekelder.be'),
                text(FiscalOrganiserField.Phone, '0470 12 34 56'),
                choice('certification.type', 'authorities'),
                text('certification.name', 'Stad Gent'),
                text('certification.companyNumber', '0207.451.227'),
                addressAnswer('certification.address', address),
            ],
            overrides,
        ),
    };
}

function createDocument(id = 'document-1', overrides: RecordAnswer[] = []): BelcotaxDocumentInput {
    return {
        id,
        fieldAnswers: toMap(
            [
                text('debtor.firstName', 'An'),
                text('debtor.lastName', 'Claes'),
                text('debtor.nationalRegisterNumber', '85.07.30-033.28'),
                addressAnswer('debtor.address', address),
                text('member.firstName', 'Noah'),
                text('member.lastName', 'Claes'),
                text('member.nationalRegisterNumber', '18.05.05-123.72'),
                date('member.birthDay', new Date(2018, 4, 5)),
                addressAnswer('member.address', address),
                date('registration.startDate', new Date(2026, 6, 1)),
                date('registration.endDate', new Date(2026, 6, 5)),
                price('registration.price', 75_0000),
            ],
            overrides,
        ),
    };
}

function parseLines(jsonl: string) {
    return jsonl
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function buildFile(template: BelcotaxTemplateInput, documents: BelcotaxDocumentInput[]) {
    const build = BelcotaxJsonlService.build(template, documents);
    return {
        build,
        lines: parseLines(BelcotaxJsonlService.toJsonl(build.resources, build.fiches)),
    };
}

function hashes(template: BelcotaxTemplateInput, documents: BelcotaxDocumentInput[]) {
    return BelcotaxJsonlService.build(template, documents).fiches.map((fiche) => fiche.hash);
}

describe('BelcotaxJsonlService', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    test('A typical template becomes a valid file with the resources before the fiches', () => {
        const { build, lines } = buildFile(createTemplate(), [createDocument()]);

        expect(build.issues).toEqual([]);
        expect(lines).toEqual([
            {
                $s: 'urn:r:d:c:1:nl',
                k: 'STA-contact-template-1',
                e: 'els@dekelder.be',
                l: 'nl',
                fn: ['Els'],
                ln: ['Wouters'],
                p: { m: '+32470123456' },
            },
            {
                $s: 'urn:r:d:o:1:nl',
                k: 'STA-org-template-1',
                n: { nl: 'Jeugdhuis De Kelder vzw' },
                i: { cbein: '0123456749' },
                a: { l: '150', s: 'Kerkstraat', n: '1', p: '9000', c: 'Gent' },
            },
            {
                $s: 'urn:r:d:o:1:nl',
                k: 'STA-cert-template-1',
                n: { nl: 'Stad Gent' },
                i: { cbein: '0207451227' },
                a: { l: '150', s: 'Kerkstraat', n: '1', p: '9000', c: 'Gent' },
            },
            {
                $s: 'urn:r:d:p:1:nl',
                k: 'STA-2026-document-1-b',
                i: { ssin: '85073003328' },
                fn: ['An'],
                ln: ['Claes'],
                a: { l: '150', s: 'Kerkstraat', n: '1', p: '9000', c: 'Gent' },
            },
            {
                $s: 'urn:r:d:p:1:nl',
                k: 'STA-2026-document-1-c',
                i: { ssin: '18050512372' },
                fn: ['Noah'],
                ln: ['Claes'],
                bd: '2018-05-05',
                a: { l: '150', s: 'Kerkstraat', n: '1', p: '9000', c: 'Gent' },
            },
            {
                $s: 'urn:f:d:2026:86:3:nl',
                k: 'STA-2026-document-1',
                d: 'STA-org-template-1',
                b: 'STA-2026-document-1-b',
                childRef: 'STA-2026-document-1-c',
                c: 'STA-contact-template-1',
                '4101': [{ 2055: '2026-07-01', 2056: '2026-07-05', 2110: 5, 2060: 75 }],
                '2031': '2',
                certRef: 'STA-cert-template-1',
            },
        ]);
    });

    test('The lines of every document are kept apart, the resources are only written once', () => {
        const { build, lines } = buildFile(createTemplate(), [
            createDocument('document-1'),
            createDocument('document-2'),
        ]);

        expect(
            build.fiches.map((fiche) => [
                fiche.documentId,
                fiche.key,
                fiche.lines.map((line) => line['k']),
            ]),
        ).toEqual([
            [
                'document-1',
                'STA-2026-document-1',
                ['STA-2026-document-1-b', 'STA-2026-document-1-c', 'STA-2026-document-1'],
            ],
            [
                'document-2',
                'STA-2026-document-2',
                ['STA-2026-document-2-b', 'STA-2026-document-2-c', 'STA-2026-document-2'],
            ],
        ]);
        expect(lines.map((line) => line['k'])).toEqual([
            'STA-contact-template-1',
            'STA-org-template-1',
            'STA-cert-template-1',
            'STA-2026-document-1-b',
            'STA-2026-document-1-c',
            'STA-2026-document-1',
            'STA-2026-document-2-b',
            'STA-2026-document-2-c',
            'STA-2026-document-2',
        ]);
    });

    test('Prices are converted from 4 decimal places to euros', () => {
        const { build, lines } = buildFile(createTemplate(), [
            createDocument('document-1', [
                date('registration.endDate', new Date(2026, 6, 3)),
                price('registration.price', 33_3333),
            ]),
        ]);

        expect(build.issues).toEqual([]);
        expect(lines.find((line) => line['k'] === 'STA-2026-document-1')!['4101']).toEqual([
            { 2055: '2026-07-01', 2056: '2026-07-03', 2110: 3, 2060: 33.33 },
        ]);
    });

    // A period that is trimmed to the last day before the child is too old keeps the end time of the group
    test('A period of one day can start later in the day than it ends', () => {
        const { build, lines } = buildFile(createTemplate(), [
            createDocument('document-1', [
                date('registration.startDate', new Date(2026, 6, 1, 14)),
                date('registration.endDate', new Date(2026, 6, 1, 10)),
            ]),
        ]);

        expect(build.issues).toEqual([]);
        expect(lines.find((line) => line['k'] === 'STA-2026-document-1')!['4101']).toEqual([
            { 2055: '2026-07-01', 2056: '2026-07-01', 2110: 1, 2060: 75 },
        ]);
    });

    test.each([
        ['0470 12 34 56', { m: '+32470123456' }],
        ['09 123 45 67', { l: '+3291234567' }],
        // The zone of Liege starts with the same digit as mobile numbers
        ['04 381 01 01', { l: '+3243810101' }],
    ])('The phone number %s of the contact person is mobile or a landline', (phone, expected) => {
        const { lines } = buildFile(createTemplate([text(FiscalOrganiserField.Phone, phone)]), [
            createDocument(),
        ]);

        expect(lines.find((line) => line['k'] === 'STA-contact-template-1')!['p']).toEqual(
            expected,
        );
    });

    test('Names with quotes and backslashes stay valid JSON', () => {
        const { lines } = buildFile(createTemplate(), [
            createDocument('document-1', [
                text('member.firstName', 'Noah "Nono"'),
                text('member.lastName', "D'Hondt \\ Claes"),
            ]),
        ]);

        const child = lines.find((line) => line['k'] === 'STA-2026-document-1-c')!;
        expect(child['fn']).toEqual(['Noah "Nono"']);
        expect(child['ln']).toEqual(["D'Hondt \\ Claes"]);
    });

    test('A certification exception has no certifier', () => {
        const { build, lines } = buildFile(
            createTemplate([choice('certification.type', 'exception')]),
            [createDocument()],
        );

        expect(build.issues).toEqual([]);
        const fiche = lines.find((line) => line['k'] === 'STA-2026-document-1')!;
        expect(fiche['2031']).toBe('0');
        expect(fiche['certRef']).toBeUndefined();
        expect(lines.some((line) => line['k'] === 'STA-cert-template-1')).toBe(false);
    });

    describe('Organiser', () => {
        test('The company number is optional when the address is complete', () => {
            const { build, lines } = buildFile(
                createTemplate([text(FiscalOrganiserField.CompanyNumber, null)]),
                [createDocument()],
            );

            expect(build.issues).toEqual([]);
            expect(build.fiches).toHaveLength(1);
            expect(lines.find((line) => line['k'] === 'STA-org-template-1')).toEqual({
                $s: 'urn:r:d:o:1:nl',
                k: 'STA-org-template-1',
                n: { nl: 'Jeugdhuis De Kelder vzw' },
                a: { l: '150', s: 'Kerkstraat', n: '1', p: '9000', c: 'Gent' },
            });
        });

        test('Without company number, an incomplete address blocks the whole template (zone 2.032)', () => {
            const build = BelcotaxJsonlService.build(
                createTemplate([
                    text(FiscalOrganiserField.CompanyNumber, null),
                    addressAnswer(FiscalOrganiserField.CompanyAddress, { ...address, street: '' }),
                ]),
                [createDocument()],
            );

            expect(build.issues).toEqual([
                {
                    documentId: null,
                    field: FiscalOrganiserField.CompanyAddress,
                    message: expect.stringContaining('adres van de organisator'),
                },
            ]);
        });

        test('With a company number, the address of the organiser is not required', () => {
            const build = BelcotaxJsonlService.build(
                createTemplate([addressAnswer(FiscalOrganiserField.CompanyAddress, null)]),
                [createDocument()],
            );

            expect(build.issues).toEqual([]);
        });

        test('Without company number, an address in a country Belcotax does not know blocks the template', () => {
            const build = BelcotaxJsonlService.build(
                createTemplate([
                    text(FiscalOrganiserField.CompanyNumber, null),
                    addressAnswer(FiscalOrganiserField.CompanyAddress, {
                        ...address,
                        country: Country.Other,
                    }),
                ]),
                [createDocument()],
            );

            expect(build.issues).toEqual([
                {
                    documentId: null,
                    field: FiscalOrganiserField.CompanyAddress,
                    message: expect.stringContaining('kent het land'),
                },
            ]);
        });

        test.each([
            ['is too short', '12345'],
            ['misses a digit', '0207.451.22'],
            ['has a typo', '0207.451.228'],
        ])('A company number that %s blocks the template', (_, companyNumber) => {
            for (const field of [
                FiscalOrganiserField.CompanyNumber,
                'certification.companyNumber',
            ]) {
                const build = BelcotaxJsonlService.build(
                    createTemplate([text(field, companyNumber)]),
                    [createDocument()],
                );

                expect(build.issues).toEqual([
                    {
                        documentId: null,
                        field,
                        message: expect.stringContaining('ondernemingsnummer'),
                    },
                ]);
            }
        });

        test('Our copy of the organisation schema requires a full address without company number', () => {
            const line = { $s: 'urn:r:d:o:1:nl', k: 'STA-org-1', n: { nl: 'Chiro Sint-Jan' } };
            const fullAddress = { l: '150', s: 'Kerkstraat', p: '9000', c: 'Gent' };

            expect(BelcotaxSchemas.isValid('organisation', line)).toBe(false);
            expect(
                BelcotaxSchemas.isValid('organisation', {
                    ...line,
                    a: { l: '150', p: '9000', c: 'Gent' },
                }),
            ).toBe(false);
            expect(
                BelcotaxSchemas.isValid('organisation', { ...line, i: { vcode: 'V1234567' } }),
            ).toBe(false);
            expect(BelcotaxSchemas.isValid('organisation', { ...line, a: fullAddress })).toBe(true);
            expect(
                BelcotaxSchemas.isValid('organisation', { ...line, i: { cbein: '0123456749' } }),
            ).toBe(true);
        });
    });

    test('The contact person needs a first name, last name and e-mail address', () => {
        const build = BelcotaxJsonlService.build(
            createTemplate([
                text(FiscalOrganiserField.ContactLastName, ''),
                text(FiscalOrganiserField.Email, null),
            ]),
            [createDocument()],
        );

        expect(build.issues.map((issue) => [issue.documentId, issue.field])).toEqual([
            [null, FiscalOrganiserField.ContactLastName],
            [null, FiscalOrganiserField.Email],
        ]);
    });

    test('An e-mail address Belcotax refuses blocks the template', () => {
        const build = BelcotaxJsonlService.build(
            createTemplate([text(FiscalOrganiserField.Email, 'els@dekelder')]),
            [createDocument()],
        );

        expect(build.issues).toEqual([
            {
                documentId: null,
                field: FiscalOrganiserField.Email,
                message: expect.stringContaining('e-mailadres'),
            },
        ]);
    });

    test('A certifier without name blocks the template', () => {
        const build = BelcotaxJsonlService.build(createTemplate([text('certification.name', '')]), [
            createDocument(),
        ]);

        expect(build.issues).toEqual([
            { documentId: null, field: 'certification.name', message: expect.any(String) },
        ]);
    });

    test('A certifier without company number in a country Belcotax does not know blocks the template', () => {
        const build = BelcotaxJsonlService.build(
            createTemplate([
                text('certification.companyNumber', null),
                addressAnswer('certification.address', { ...address, country: Country.Other }),
            ]),
            [createDocument()],
        );

        expect(build.issues).toEqual([
            {
                documentId: null,
                field: 'certification.address',
                message: expect.stringContaining('kent het land'),
            },
        ]);
    });

    test('A template without certification type is blocked', () => {
        const build = BelcotaxJsonlService.build(
            createTemplate([choice('certification.type', null)]),
            [createDocument()],
        );

        expect(build.issues).toEqual([
            { documentId: null, field: 'certification.type', message: expect.any(String) },
        ]);
    });

    describe('Hash', () => {
        test('Is the same for the same answers and differs between documents', () => {
            const first = hashes(createTemplate(), [
                createDocument('document-1'),
                createDocument('document-2'),
            ]);
            const second = hashes(createTemplate(), [
                createDocument('document-1'),
                createDocument('document-2'),
            ]);

            expect(first).toEqual(second);
            expect(first[0]).toMatch(/^[0-9a-f]{64}$/);
            expect(first[0]).not.toBe(first[1]);
        });

        test.each([
            ['organiser', text(FiscalOrganiserField.CompanyName, 'Jeugdhuis De Zolder vzw')],
            ['contact person', text(FiscalOrganiserField.Email, 'info@dekelder.be')],
            ['phone of the contact person', text(FiscalOrganiserField.Phone, '09 123 45 67')],
            ['certifier', text('certification.name', 'Stad Antwerpen')],
        ])('Changes for every document when the %s changes', (_, answer) => {
            const before = hashes(createTemplate(), [
                createDocument('document-1'),
                createDocument('document-2'),
            ]);
            const after = hashes(createTemplate([answer]), [
                createDocument('document-1'),
                createDocument('document-2'),
            ]);

            expect(after).toHaveLength(2);
            expect(after[0]).not.toBe(before[0]);
            expect(after[1]).not.toBe(before[1]);
        });

        test('Only changes for the document whose answers change', () => {
            const before = hashes(createTemplate(), [
                createDocument('document-1'),
                createDocument('document-2'),
            ]);
            const after = hashes(createTemplate(), [
                createDocument('document-1', [price('registration.price', 80_0000)]),
                createDocument('document-2'),
            ]);

            expect(after[0]).not.toBe(before[0]);
            expect(after[1]).toBe(before[1]);
        });

        test('Does not change for answers Belcotax does not receive', () => {
            const before = hashes(createTemplate(), [createDocument()]);
            const after = hashes(createTemplate([text('signature.name', 'Els Wouters')]), [
                createDocument('document-1', [text('debtor.email', 'an@example.com')]),
            ]);

            expect(after).toEqual(before);
        });
    });

    test('A cancellation line refers to the key of the fiche', () => {
        expect(BelcotaxJsonlService.buildCancellation('STA-2026-document-9')).toEqual({
            $s: 'urn:f:x:1',
            k: 'STA-2026-document-9',
        });
        expect(() => BelcotaxJsonlService.buildCancellation('')).toThrow();
        expect(() => BelcotaxJsonlService.buildCancellation('x'.repeat(256))).toThrow();

        const build = BelcotaxJsonlService.build(createTemplate(), []);
        const lines = parseLines(
            BelcotaxJsonlService.toJsonl(
                build.resources,
                [],
                [BelcotaxJsonlService.buildCancellation('STA-2026-document-9')],
            ),
        );
        expect(lines.at(-1)).toEqual({ $s: 'urn:f:x:1', k: 'STA-2026-document-9' });
    });

    test('A line the schema refuses is reported as an issue of that document instead of sent', () => {
        const isValid = BelcotaxSchemas.isValid.bind(BelcotaxSchemas);
        vi.spyOn(BelcotaxSchemas, 'isValid').mockImplementation((schema, line) => {
            if (line['k'] === 'STA-2026-document-1-c') {
                return false;
            }
            return isValid(schema, line);
        });

        const build = BelcotaxJsonlService.build(createTemplate(), [
            createDocument('document-1'),
            createDocument('document-2'),
        ]);

        expect(build.issues).toEqual([
            {
                documentId: 'document-1',
                field: null,
                message: expect.any(String),
                isMappingError: true,
            },
        ]);
        expect(build.fiches.map((fiche) => fiche.documentId)).toEqual(['document-2']);
    });

    test('Every key has the STA prefix, so other software of the sender cannot overwrite it', () => {
        const { lines } = buildFile(createTemplate(), [createDocument()]);

        expect(
            lines.map((line) => line['k'] as string).every((key) => key.startsWith('STA-')),
        ).toBe(true);
    });

    describe('Documents that Belcotax would refuse are left out', () => {
        const cases: [string, RecordAnswer[], string][] = [
            [
                'a national register number with a wrong check digit',
                [text('member.nationalRegisterNumber', '18.05.05-123.45')],
                'member.nationalRegisterNumber',
            ],
            // Passes the check digit, but there is no 13th month
            [
                'a national register number with an impossible month',
                [text('debtor.nationalRegisterNumber', '85.13.30-033.70')],
                'debtor.nationalRegisterNumber',
            ],
            [
                'a debtor without national register number and last name',
                [text('debtor.nationalRegisterNumber', null), text('debtor.lastName', '')],
                'debtor.lastName',
            ],
            [
                'a debtor without national register number and full address',
                [
                    text('debtor.nationalRegisterNumber', null),
                    addressAnswer('debtor.address', { ...address, postalCode: '' }),
                ],
                'debtor.address',
            ],
            [
                'a child without national register number and birth day',
                [text('member.nationalRegisterNumber', null), date('member.birthDay', null)],
                'member.birthDay',
            ],
            [
                'a child without national register number in a country Belcotax does not know',
                [
                    text('member.nationalRegisterNumber', ''),
                    addressAnswer('member.address', { ...address, country: Country.Other }),
                ],
                'member.address',
            ],
            [
                'the same national register number for debtor and child',
                [text('member.nationalRegisterNumber', '85073003328')],
                'member.nationalRegisterNumber',
            ],
            ['no start date', [date('registration.startDate', null)], 'registration.startDate'],
            [
                'an end date before the start date',
                [date('registration.endDate', new Date(2026, 5, 30))],
                'registration.endDate',
            ],
            [
                'more days than the period',
                [
                    RecordIntegerAnswer.create({
                        settings: RecordSettings.create({
                            id: 'registration.days',
                            type: RecordType.Integer,
                        }),
                        value: 6,
                    }),
                ],
                'registration.days',
            ],
            ['no amount', [price('registration.price', 0)], 'registration.price'],
            [
                'an amount that rounds to 0 euro',
                [price('registration.price', 40)],
                'registration.price',
            ],
        ];

        test.each(cases)('%s', (_, overrides, field) => {
            const { build, lines } = buildFile(createTemplate(), [
                createDocument('document-1', overrides),
                createDocument('document-2'),
            ]);

            expect(build.issues).toEqual([
                { documentId: 'document-1', field, message: expect.any(String) },
            ]);
            expect(build.fiches.map((fiche) => fiche.documentId)).toEqual(['document-2']);
            expect(
                lines.some((line) => (line['k'] as string).startsWith('STA-2026-document-1')),
            ).toBe(false);
        });

        test('a person without national register number but with name and full address is accepted', () => {
            const build = BelcotaxJsonlService.build(createTemplate(), [
                createDocument('document-1', [
                    text('debtor.nationalRegisterNumber', null),
                    text('member.nationalRegisterNumber', null),
                ]),
            ]);

            expect(build.issues).toEqual([]);
            expect(build.fiches[0].lines[0]['i']).toBeUndefined();
        });
    });

    test('Unsupported income years are refused', () => {
        expect(BelcotaxJsonlService.isSupportedYear(2025)).toBe(false);
        expect(() => BelcotaxJsonlService.build({ ...createTemplate(), year: 2025 }, [])).toThrow();
    });

    test('The template-wide answers can be checked for a year without known fiche version', () => {
        expect(BelcotaxJsonlService.getTemplateIssues({ ...createTemplate(), year: 2027 })).toEqual(
            [],
        );
        expect(
            BelcotaxJsonlService.getTemplateIssues({
                ...createTemplate([text(FiscalOrganiserField.CompanyName, '')]),
                year: 2027,
            }),
        ).toEqual([
            {
                documentId: null,
                field: FiscalOrganiserField.CompanyName,
                message: expect.any(String),
            },
        ]);
    });
});
