import { ArrayDecoder, EnumDecoder } from '@stamhoofd/common-encoding';
import { AuditLogPatchItem, AuditLogPatchItemType, AuditLogReplacement, AuditLogReplacementType, BaseOrganization, EventNotification, EventNotificationStatus, MemberDetails, NationalRegisterNumberOptOut, OrganizationEventType, Parent, RichText, TranslatedString, WebshopMetaData } from '@stamhoofd/structures';
import { CustomIcon } from '@stamhoofd/structures/files/CustomIcon.js';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { Multilingual } from '@stamhoofd/structures/webshops/Multilingual.js';
import { Language } from '@stamhoofd/types/Language';
import { ObjectDiffer } from './ObjectDiffer.js';

describe('ObjectDiffer', () => {
    test('Changing an enum to a symbol', () => {
        const a = WebshopMetaData.create({ defaultLanguage: Language.French });
        const [item] = ObjectDiffer.diff(a, a.patch({ defaultLanguage: Multilingual }));

        expect(item.oldValue).toEqual(AuditLogReplacement.enum('Language', Language.French));
        expect(item.value).toEqual(AuditLogReplacement.key('multilingual'));
    });

    test('Changing a string field', () => {
        const a = MemberDetails.create({
            firstName: 'Simon',
            lastName: 'Tester',
        });
        const b = a.patch({
            lastName: 'Test',
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Changed,
                key: AuditLogReplacement.key('lastName'),
                oldValue: AuditLogReplacement.string('Tester'),
                value: AuditLogReplacement.string('Test'),
            }),
        ]);
    });

    test('Replacing an own svg icon by another one', () => {
        const a = OrganizationEventType.create({ icon: CustomIcon.create({ svg: '<svg>a</svg>' }) });
        const b = a.patch({ icon: CustomIcon.create({ svg: '<svg>b</svg>' }) });

        const items = ObjectDiffer.diff(a, b);
        expect(items).toHaveLength(1);
        expect(items[0].oldValue?.value).toBe('<svg>a</svg>');
        expect(items[0].value?.value).toBe('<svg>b</svg>');
        expect(items[0].value?.toString()).toBe($t('Ander icoon'));
    });

    test('Adding a string field', () => {
        const a = MemberDetails.create({
            firstName: 'Simon',
        });
        const b = a.patch({
            memberNumber: '1234',
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Added,
                key: AuditLogReplacement.key('memberNumber'),
                value: AuditLogReplacement.string('1234'),
            }),
        ]);
    });

    test('Adding a relation field', () => {
        const a = MemberDetails.create({
            firstName: 'Simon',
        });
        const b = a.patch({
            parents: [
                Parent.create({
                    firstName: 'Ouder',
                }),
            ],
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Added,
                key: AuditLogReplacement.array([AuditLogReplacement.key('parents'), AuditLogReplacement.string('Ouder (%2Z)')]),
            }),
        ]);
    });

    test('Removing a relation field', () => {
        const a = MemberDetails.create({
            firstName: 'Simon',
            parents: [
                Parent.create({
                    firstName: 'Ouder',
                }),
            ],
        });
        const b = a.patch({
            parents: [],
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Removed,
                key: AuditLogReplacement.array([AuditLogReplacement.key('parents'), AuditLogReplacement.string('Ouder (%2Z)')]),
            }),
        ]);
    });

    test('Changing a relation field', () => {
        const a = MemberDetails.create({
            firstName: 'Simon',
            parents: [
                Parent.create({
                    firstName: 'Ouder',
                }),
            ],
        });
        const b = a.patch({
            parents: [
                Parent.create({
                    id: a.parents[0].id,
                    firstName: 'Oudertje',
                    createdAt: a.parents[0].createdAt,
                }),
            ],
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Changed,
                key: AuditLogReplacement.array([AuditLogReplacement.key('parents'), AuditLogReplacement.string('Ouder (%2Z)'), AuditLogReplacement.key('firstName')]),
                oldValue: AuditLogReplacement.string('Ouder'),
                value: AuditLogReplacement.string('Oudertje'),
            }),
        ]);
    });

    describe('Censored properties', () => {
        const censoredItem = (type: AuditLogPatchItemType, key: AuditLogReplacement) => AuditLogPatchItem.create({ type, key });

        test.each([
            [AuditLogPatchItemType.Added, null, 'NEW'],
            [AuditLogPatchItemType.Changed, 'OLD', 'NEW'],
            [AuditLogPatchItemType.Changed, 'OLD', NationalRegisterNumberOptOut],
            [AuditLogPatchItemType.Removed, 'OLD', null],
        ])('Is %s without its values', (type, oldValue, value) => {
            const a = MemberDetails.create({ firstName: 'Simon', nationalRegisterNumber: oldValue });
            const b = MemberDetails.create({ ...a, nationalRegisterNumber: value });
            const expected = [censoredItem(type, AuditLogReplacement.key('nationalRegisterNumber'))];

            expect(ObjectDiffer.diff(a, b)).toEqual(expected);

            // A patch does not have the methods of MemberDetails. Its unset properties are in the diff as removed
            const patchItems = ObjectDiffer.diff(a, MemberDetails.patch({ nationalRegisterNumber: value }));
            expect(patchItems.filter(i => i.key.toKey() === 'nationalRegisterNumber')).toEqual(expected);
        });

        test('Is not in the diff when it did not change', () => {
            const a = MemberDetails.create({ firstName: 'Simon', securityCode: 'CODE' });

            expect(ObjectDiffer.diff(a, a.clone())).toEqual([]);
        });

        test('In a nested object', () => {
            const parent = Parent.create({ firstName: 'Ouder', nationalRegisterNumber: 'OLD' });
            const a = MemberDetails.create({ firstName: 'Simon', parents: [parent] });
            const b = MemberDetails.create({
                ...a,
                parents: [Parent.create({ ...parent, nationalRegisterNumber: 'NEW' })],
            });

            expect(ObjectDiffer.diff(a, b, AuditLogReplacement.key('details'))).toEqual([
                censoredItem(AuditLogPatchItemType.Changed, AuditLogReplacement.array([
                    AuditLogReplacement.key('details.parents'),
                    AuditLogReplacement.string('Ouder (%2Z)'),
                    AuditLogReplacement.key('nationalRegisterNumber'),
                ])),
            ]);
        });

        test('Gives one change for an object, without the keys of its nested values', () => {
            class Censored {
                tags: Map<string, string>;
                constructor(tags: Map<string, string>) {
                    this.tags = tags;
                }

                getDiffCensoredProperties() {
                    return ['tags'];
                }
            }

            expect(ObjectDiffer.diff(
                new Censored(new Map()),
                new Censored(new Map([['SECRET-1', 'a'], ['SECRET-2', 'b']])),
            )).toEqual([
                censoredItem(AuditLogPatchItemType.Changed, AuditLogReplacement.key('tags')),
            ]);
        });
    });

    test('Changing an enum field uses a typed enum replacement', () => {
        const a = EventNotification.create({
            typeId: 'type-id',
            organization: BaseOrganization.create({ id: 'organization-id' }),
            status: EventNotificationStatus.Draft,
        });
        const b = a.patch({
            status: EventNotificationStatus.Pending,
        });

        expect(ObjectDiffer.diff(a, b)).toEqual([
            AuditLogPatchItem.create({
                type: AuditLogPatchItemType.Changed,
                key: AuditLogReplacement.key('status'),
                oldValue: AuditLogReplacement.create({
                    id: 'EventNotificationStatus',
                    value: EventNotificationStatus.Draft,
                    type: AuditLogReplacementType.Enum,
                }),
                value: AuditLogReplacement.create({
                    id: 'EventNotificationStatus',
                    value: EventNotificationStatus.Pending,
                    type: AuditLogReplacementType.Enum,
                }),
            }),
        ]);
    });

    test('Changing an enum array uses typed enum keys and values', () => {
        const diff = ObjectDiffer.diff(
            [EventNotificationStatus.Draft],
            [EventNotificationStatus.Pending],
            AuditLogReplacement.key('statuses'),
            new ArrayDecoder(new EnumDecoder(EventNotificationStatus)),
        );

        expect(diff).toHaveLength(2);
        expect(diff[0].key).toMatchObject({
            type: AuditLogReplacementType.Array,
            values: [
                { value: 'statuses', type: AuditLogReplacementType.Key },
                { id: 'EventNotificationStatus', value: EventNotificationStatus.Pending, type: AuditLogReplacementType.Enum },
            ],
        });
        expect(diff[0].value).toMatchObject({
            id: 'EventNotificationStatus',
            value: EventNotificationStatus.Pending,
            type: AuditLogReplacementType.Enum,
        });
        expect(diff[1].key).toMatchObject({
            type: AuditLogReplacementType.Array,
            values: [
                { value: 'statuses', type: AuditLogReplacementType.Key },
                { id: 'EventNotificationStatus', value: EventNotificationStatus.Draft, type: AuditLogReplacementType.Enum },
            ],
        });
        expect(diff[1].oldValue).toMatchObject({
            id: 'EventNotificationStatus',
            value: EventNotificationStatus.Draft,
            type: AuditLogReplacementType.Enum,
        });
    });

    describe('Translated texts', () => {
        const { Dutch, French, English } = Language;
        type Texts = string | { [key in Language]?: string };

        function richText(text: string) {
            return RichText.create({ html: `<p>${text}</p>`, text });
        }

        const types = [
            {
                name: 'TranslatedString',
                create: (texts: Texts) => new TranslatedString(texts),
            },
            {
                name: 'TranslatedRichText',
                create: (texts: Texts) => new TranslatedRichText(
                    typeof texts === 'string'
                        ? richText(texts)
                        : Object.fromEntries(Object.entries(texts).map(([language, text]) => [language, richText(text)])),
                ),
            },
        ];

        test.each(types)('$name logs every changed language', ({ create }) => {
            const diff = (from: Texts, to: Texts) => ObjectDiffer.diff(create(from), create(to), AuditLogReplacement.key('description'))
                .map(item => [item.key.toKey(), item.oldValue?.value ?? null, item.value?.value ?? null]);

            expect(diff('Hallo', 'Hallo')).toEqual([]);
            expect(diff('Hallo', 'Dag')).toEqual([['description', 'Hallo', 'Dag']]);
            expect(diff({ [Dutch]: 'Hallo', [French]: 'Bonjour' }, { [Dutch]: 'Dag', [French]: 'Bonjour', [English]: 'Hi' })).toEqual([
                ['description.nl', 'Hallo', 'Dag'],
                ['description.en', null, 'Hi'],
            ]);

            // With the name of the language
            expect(ObjectDiffer.diff(create({ [Dutch]: 'Hallo' }), create({ [Dutch]: 'Dag' }), AuditLogReplacement.key('description'))[0].key.values.at(-1))
                .toEqual(AuditLogReplacement.enum('Language', Dutch));

            // A language was removed
            expect(diff({ [Dutch]: 'Hallo', [French]: 'Bonjour' }, { [Dutch]: 'Hallo' })).toEqual([['description.fr', 'Bonjour', null]]);

            // The text without a language was shown in every language
            expect(diff('Hallo', { [Dutch]: 'Hallo' })).toEqual([]);
            expect(diff('Hallo', { [Dutch]: 'Dag' })).toEqual([['description.nl', 'Hallo', 'Dag']]);
            expect(diff({ [Dutch]: 'Hallo', [French]: 'Bonjour' }, 'Weg')).toEqual([
                ['description.nl', 'Hallo', 'Weg'],
                ['description.fr', 'Bonjour', 'Weg'],
            ]);
        });
    });
});
