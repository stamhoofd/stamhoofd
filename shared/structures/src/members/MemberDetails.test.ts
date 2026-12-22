import { ObjectData } from '@stamhoofd/common-encoding';
import { Address } from '../addresses/Address.js';
import { Group } from '../Group.js';
import { GroupSettings } from '../GroupSettings.js';
import { MemberDetails } from './MemberDetails.js';
import { Parent } from './Parent.js';
import { ParentType } from './ParentType.js';
import {
    UitpasNumberDetails,
    UitpasSocialTariff,
    UitpasSocialTariffStatus,
} from './UitpasNumberDetails.js';

describe('Correctly merge multiple details together', () => {
    test('Merge', () => {
        const parent = Parent.create({
            firstName: 'Gekke',
            lastName: 'Test',
        });
        // The user gave permission for data collection
        const original = MemberDetails.create({
            firstName: 'Robot',
            parents: [
                Parent.create({
                    firstName: 'Linda',
                    lastName: 'Aardappel',
                }),
                parent,
            ],
        });

        // The user didn't gave permissons for data collection
        const incoming = MemberDetails.create({
            firstName: 'Robot',
            parents: [
                Parent.create({
                    firstName: 'Andere',
                    lastName: 'Test',
                }),
                Parent.create({
                    firstName: 'Linda',
                    lastName: 'Aardappel',
                }),
                Parent.create({
                    id: parent.id,
                    firstName: 'Gewijzigd',
                    lastName: 'Aardappel',
                }),
            ],
        });

        // Only keep the heart + food allergies
        original.merge(incoming);

        expect(original.parents.map((r) => r.firstName)).toEqual(['Linda', 'Gewijzigd', 'Andere']);
    });

    describe('mergeParents', () => {
        test('Parents with the same name', () => {
            const parent1 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(1000),
                email: 'parent1@gmail.com',
                createdAt: new Date(500),
            });

            const parent2 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(2000),
                email: 'parent2@gmail.com',
                createdAt: new Date(1500),
            });

            const parent3 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(500),
                email: 'parent3@gmail.com',
                createdAt: new Date(0),
            });

            // The user didn't gave permissons for data collection
            const incoming = MemberDetails.create({
                firstName: 'Robot',
                parents: [parent1, parent2, parent3],
            });

            MemberDetails.mergeParents([incoming]);
            expect(incoming.parents).toEqual([
                Parent.create({
                    ...parent2,
                    createdAt: new Date(0),
                    id: parent3.id,
                    alternativeEmails: [parent1.email!, parent3.email!],
                }),
            ]);
        });

        test('The olderst id and createdAt are always maintained', () => {
            const parent1 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(1000),
                email: 'parent1@gmail.com',
                createdAt: new Date(500),
            });

            const parent2 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(2000),
                email: 'parent2@gmail.com',
                createdAt: new Date(0), // we'll thse this one + id
            });

            const parent3 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(500),
                email: 'parent3@gmail.com',
                createdAt: new Date(200),
            });

            // The user didn't gave permissons for data collection
            const incoming = MemberDetails.create({
                firstName: 'Robot',
                parents: [parent1, parent2, parent3],
            });

            MemberDetails.mergeParents([incoming]);
            expect(incoming.parents).toEqual([
                Parent.create({
                    ...parent2,
                    alternativeEmails: [parent1.email!, parent3.email!],
                }),
            ]);
        });

        test('Parents with the same id override each other', () => {
            const parent1 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(1000),
                email: 'parent1@gmail.com',
                createdAt: new Date(500),
            });

            const parent2 = Parent.create({
                id: parent1.id,
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(2000),
                email: 'parent2@gmail.com',
                createdAt: new Date(1500),
            });

            const parent3 = Parent.create({
                id: parent1.id,
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(500),
                email: 'parent3@gmail.com',
                createdAt: new Date(0),
            });

            // The user didn't gave permissons for data collection
            const incoming = MemberDetails.create({
                firstName: 'Robot',
                parents: [parent1, parent2, parent3],
            });

            MemberDetails.mergeParents([incoming]);
            expect(incoming.parents).toEqual([
                Parent.create({
                    ...parent2,
                    createdAt: new Date(0), // Oldest created at is still used
                }),
            ]);
        });

        test('Merging happens across id and names', () => {
            // History:
            // 1_000: Parent created with name 'Gekke Test'
            // 2_000: Parent added an email address with the same id
            // 3_000: Some member created the same parent with name 'Gekke Test' but a different ID
            // 4_000: The name of that second parent was changed to 'Gekke2 Test2'
            // 5_000: The email address of the second parent was changed to 'gekke2@example.com'

            // We have 5 members, each with a copy of the parent at that time - if we merge them, we should get the changes in order merged.

            const parent1 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                email: 'oldest@example.com', // This is ignored because it is overwritten by a parent with the same id
                createdAt: new Date(1000),
                updatedAt: new Date(1000),
            });

            const parent2 = Parent.create({
                id: parent1.id,
                firstName: 'Gekke',
                lastName: 'Test',
                email: 'gekke@example.com',
                createdAt: new Date(1000),
                updatedAt: new Date(2000),
            });

            const parent3 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                email: 'gekke@example.com',
                createdAt: new Date(3000),
                updatedAt: new Date(3000),
            });

            const parent4 = Parent.create({
                id: parent3.id,
                firstName: 'Gekke2',
                lastName: 'Test',
                email: 'gekke@example.com',
                // Because the id has changed here, we'll merge the parents with a different id
                createdAt: new Date(3000),
                updatedAt: new Date(4000),
            });

            const parent5 = Parent.create({
                id: parent3.id,
                firstName: 'Gekke2',
                lastName: 'Test',
                email: 'gekke2@example.com',
                createdAt: new Date(3000),
                updatedAt: new Date(5000),
            });

            const member1 = MemberDetails.create({
                firstName: 'Member 1',
                parents: [parent1],
            });

            const member2 = MemberDetails.create({
                firstName: 'Member 2',
                parents: [parent2],
            });

            const member3 = MemberDetails.create({
                firstName: 'Member 3',
                parents: [parent3],
            });

            const member4 = MemberDetails.create({
                firstName: 'Member 4',
                parents: [parent4],
            });

            const member5 = MemberDetails.create({
                firstName: 'Member 5',
                parents: [parent5],
            });

            MemberDetails.mergeParents([member1, member2, member3, member4, member5]);

            const expectedParent = Parent.create({
                id: parent1.id, // Id is maintained when parents are merged with same name
                firstName: 'Gekke2',
                lastName: 'Test',
                email: 'gekke2@example.com',
                alternativeEmails: [
                    'gekke@example.com', // this is kept because there was an id change
                ],
                createdAt: new Date(1000), // First created at
                updatedAt: new Date(5000), // Last change
            });

            expect(member1.parents).toEqual([expectedParent]);
            expect(member2.parents).toEqual([expectedParent]);
            expect(member3.parents).toEqual([expectedParent]);
            expect(member4.parents).toEqual([expectedParent]);
            expect(member5.parents).toEqual([expectedParent]);

            // The parent object should reference the same object for each member
            expect(member1.parents[0]).toStrictEqual(member2.parents[0]);
            expect(member1.parents[0]).toStrictEqual(member3.parents[0]);
            expect(member1.parents[0]).toStrictEqual(member4.parents[0]);
            expect(member1.parents[0]).toStrictEqual(member5.parents[0]);
        });
    });

    describe('parent type', () => {
        test('keeps the parent type of each family member', () => {
            const parent = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                type: ParentType.Mother,
                updatedAt: new Date(1000),
                createdAt: new Date(500),
            });

            const stepParent = parent.clone();
            stepParent.type = ParentType.Stepmother;
            stepParent.updatedAt = new Date(2000);

            const member1 = MemberDetails.create({
                firstName: 'Member 1',
                parents: [parent],
            });

            const member2 = MemberDetails.create({
                firstName: 'Member 2',
                parents: [stepParent],
            });

            MemberDetails.mergeParents([member1, member2]);

            expect(member1.parents[0].type).toBe(ParentType.Mother);
            expect(member2.parents[0].type).toBe(ParentType.Stepmother);
        });

        test('keeps the parent type of each family member when other data changes', () => {
            const parent1 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                type: ParentType.Mother,
                email: 'old@example.com',
                updatedAt: new Date(1000),
                createdAt: new Date(500),
            });

            const parent2 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                type: ParentType.Stepmother,
                email: 'new@example.com',
                updatedAt: new Date(2000),
                createdAt: new Date(1500),
            });

            const member1 = MemberDetails.create({
                firstName: 'Member 1',
                parents: [parent1],
            });

            const member2 = MemberDetails.create({
                firstName: 'Member 2',
                parents: [parent2],
            });

            MemberDetails.mergeParents([member1, member2]);

            expect(member1.parents[0].email).toBe('new@example.com');
            expect(member2.parents[0].email).toBe('new@example.com');
            expect(member1.parents[0].type).toBe(ParentType.Mother);
            expect(member2.parents[0].type).toBe(ParentType.Stepmother);
        });
    });

    describe('isMemberTaxDependent', () => {
        test('isMemberTaxDependent doesnt change on both family members', () => {
            const parent1 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(1000),
                email: 'parent1@gmail.com',
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });

            const parent2 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(2000),
                email: 'parent2@gmail.com',
                createdAt: new Date(1500),
            });

            const member1 = MemberDetails.create({
                firstName: 'Member 1',
                parents: [parent1],
            });

            const member2 = MemberDetails.create({
                firstName: 'Member 2',
                parents: [parent2],
            });

            MemberDetails.mergeParents([member1, member2]);

            expect(member1.parents[0].isMemberTaxDependent).toBe(true);
            expect(member2.parents[0].isMemberTaxDependent).toBeNull();
        });

        test('changing name doesnt change isMemberTaxDependent', () => {
            const parent1 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(1000),
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });

            const parent2 = Parent.create({
                id: parent1.id,
                firstName: 'Gewijzigde',
                lastName: 'Naam',
                updatedAt: new Date(2000),
                isMemberTaxDependent: false,
                createdAt: new Date(500),
            });

            const member1 = MemberDetails.create({
                firstName: 'Member 1',
                parents: [parent1],
            });
            const member2 = MemberDetails.create({
                firstName: 'Member 2',
                parents: [parent2],
            });

            MemberDetails.mergeParents([member1, member2]);

            expect(member1.parents[0].name).toBe('Gewijzigde Naam');
            expect(member2.parents[0].name).toBe('Gewijzigde Naam');
            expect(member1.parents[0].isMemberTaxDependent).toBe(true);
            expect(member2.parents[0].isMemberTaxDependent).toBe(false);
        });

        test('changing email doesnt change isMemberTaxDependent', () => {
            const parent1 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(1000),
                email: 'old@example.com',
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });

            const parent2 = Parent.create({
                id: parent1.id,
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(2000),
                email: 'new@example.com',
                isMemberTaxDependent: false,
                createdAt: new Date(500),
            });

            const member1 = MemberDetails.create({
                firstName: 'Member 1',
                parents: [parent1],
            });
            const member2 = MemberDetails.create({
                firstName: 'Member 2',
                parents: [parent2],
            });

            MemberDetails.mergeParents([member1, member2]);

            expect(member1.parents[0].email).toBe('new@example.com');
            expect(member2.parents[0].email).toBe('new@example.com');
            expect(member1.parents[0].isMemberTaxDependent).toBe(true);
            expect(member2.parents[0].isMemberTaxDependent).toBe(false);
        });

        test('changing address doesnt change isMemberTaxDependent', () => {
            const oldAddress = Address.create({
                street: 'Old street',
                number: '1',
                postalCode: '1000',
                city: 'Brussels',
            });
            const newAddress = Address.create({
                street: 'New street',
                number: '2',
                postalCode: '9000',
                city: 'Ghent',
            });
            const parent1 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(1000),
                address: oldAddress,
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });

            const parent2 = Parent.create({
                id: parent1.id,
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(2000),
                address: newAddress,
                isMemberTaxDependent: false,
                createdAt: new Date(500),
            });

            const member1 = MemberDetails.create({
                firstName: 'Member 1',
                parents: [parent1],
            });
            const member2 = MemberDetails.create({
                firstName: 'Member 2',
                parents: [parent2],
            });

            MemberDetails.mergeParents([member1, member2]);

            expect(member1.parents[0].address).toEqual(newAddress);
            expect(member2.parents[0].address).toEqual(newAddress);
            expect(member1.parents[0].isMemberTaxDependent).toBe(true);
            expect(member2.parents[0].isMemberTaxDependent).toBe(false);
        });

        test('merging keeps most recent isMemberTaxDependent', () => {
            const parent1 = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(1000),
                isMemberTaxDependent: false,
                createdAt: new Date(500),
            });
            const parent2 = Parent.create({
                id: parent1.id,
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(2000),
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });
            const member = MemberDetails.create({
                firstName: 'Member',
                parents: [parent1, parent2],
            });

            MemberDetails.mergeParents([member]);

            expect(member.parents).toHaveLength(1);
            expect(member.parents[0].isMemberTaxDependent).toBe(true);
        });

        test('keeps each family member isMemberTaxDependent when one member has duplicate parents', () => {
            const original = Parent.create({
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(1000),
                email: 'old@example.com',
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });
            const duplicate = Parent.create({
                id: original.id,
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(3000),
                email: 'new@example.com',
                isMemberTaxDependent: false,
                createdAt: new Date(500),
            });
            const otherMemberParent = Parent.create({
                id: original.id,
                firstName: 'Gekke',
                lastName: 'Test',
                updatedAt: new Date(2000),
                email: 'intermediate@example.com',
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });
            const member1 = MemberDetails.create({
                firstName: 'Member 1',
                parents: [original, duplicate],
            });
            const member2 = MemberDetails.create({
                firstName: 'Member 2',
                parents: [otherMemberParent],
            });

            MemberDetails.mergeParents([member1, member2]);

            expect(member1.parents).toHaveLength(1);
            expect(member2.parents).toHaveLength(1);
            expect(member1.parents[0].email).toBe('new@example.com');
            expect(member2.parents[0].email).toBe('new@example.com');
            expect(member1.parents[0].isMemberTaxDependent).toBe(false);
            expect(member2.parents[0].isMemberTaxDependent).toBe(true);
        });

        test('keeps isMemberTaxDependent through name and id changes', () => {
            const parent1 = Parent.create({
                firstName: 'Original',
                lastName: 'Name',
                updatedAt: new Date(1000),
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });
            const parent2 = Parent.create({
                firstName: 'Original',
                lastName: 'Name',
                updatedAt: new Date(2000),
                isMemberTaxDependent: false,
                createdAt: new Date(1500),
            });
            const parent3 = Parent.create({
                id: parent2.id,
                firstName: 'Updated',
                lastName: 'Name',
                updatedAt: new Date(3000),
                isMemberTaxDependent: null,
                createdAt: new Date(1500),
            });
            const member1 = MemberDetails.create({ firstName: 'Member 1', parents: [parent1] });
            const member2 = MemberDetails.create({ firstName: 'Member 2', parents: [parent2] });
            const member3 = MemberDetails.create({ firstName: 'Member 3', parents: [parent3] });

            MemberDetails.mergeParents([member1, member2, member3]);

            expect(member1.parents[0].name).toBe('Updated Name');
            expect(member2.parents[0].name).toBe('Updated Name');
            expect(member3.parents[0].name).toBe('Updated Name');
            expect(member1.parents[0].isMemberTaxDependent).toBe(true);
            expect(member2.parents[0].isMemberTaxDependent).toBe(false);
            expect(member3.parents[0].isMemberTaxDependent).toBeNull();
        });

        test('does not mix isMemberTaxDependent between different parents', () => {
            const sharedParent1 = Parent.create({
                firstName: 'Shared',
                lastName: 'Parent',
                updatedAt: new Date(1000),
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });
            const sharedParent2 = Parent.create({
                id: sharedParent1.id,
                firstName: 'Updated shared',
                lastName: 'Parent',
                updatedAt: new Date(2000),
                isMemberTaxDependent: false,
                createdAt: new Date(500),
            });
            const unrelatedParent = Parent.create({
                firstName: 'Unrelated',
                lastName: 'Parent',
                updatedAt: new Date(3000),
                isMemberTaxDependent: null,
                createdAt: new Date(2500),
            });
            const member1 = MemberDetails.create({
                firstName: 'Member 1',
                parents: [sharedParent1, unrelatedParent],
            });
            const member2 = MemberDetails.create({
                firstName: 'Member 2',
                parents: [sharedParent2],
            });

            MemberDetails.mergeParents([member1, member2]);

            expect(member1.parents).toHaveLength(2);
            expect(member1.parents[0].name).toBe('Updated shared Parent');
            expect(member1.parents[0].isMemberTaxDependent).toBe(true);
            expect(member1.parents[1]).toEqual(unrelatedParent);
            expect(member2.parents[0].isMemberTaxDependent).toBe(false);
        });

        test.each([
            [true, true],
            [true, false],
            [true, null],
            [false, true],
            [false, false],
            [false, null],
            [null, true],
            [null, false],
            [null, null],
        ] as const)(
            'keeps isMemberTaxDependent %s and %s isolated between family members',
            (taxDependent1, taxDependent2) => {
                const parent1 = Parent.create({
                    firstName: 'Shared',
                    lastName: 'Parent',
                    updatedAt: new Date(1000),
                    email: 'old@example.com',
                    isMemberTaxDependent: taxDependent1,
                    createdAt: new Date(500),
                });
                const parent2 = Parent.create({
                    id: parent1.id,
                    firstName: 'Shared',
                    lastName: 'Parent',
                    updatedAt: new Date(2000),
                    email: 'new@example.com',
                    isMemberTaxDependent: taxDependent2,
                    createdAt: new Date(500),
                });
                const member1 = MemberDetails.create({ firstName: 'Member 1', parents: [parent1] });
                const member2 = MemberDetails.create({ firstName: 'Member 2', parents: [parent2] });

                MemberDetails.mergeParents([member1, member2]);

                expect(member1.parents[0].email).toBe('new@example.com');
                expect(member2.parents[0].email).toBe('new@example.com');
                expect(member1.parents[0].isMemberTaxDependent).toBe(taxDependent1);
                expect(member2.parents[0].isMemberTaxDependent).toBe(taxDependent2);
            },
        );

        test('does not transfer isMemberTaxDependent to a family member when duplicate parents with different ids merge', () => {
            const duplicate1 = Parent.create({
                firstName: 'Shared',
                lastName: 'Parent',
                updatedAt: new Date(1000),
                email: 'old@example.com',
                isMemberTaxDependent: null,
                createdAt: new Date(500),
            });
            const duplicate2 = Parent.create({
                firstName: 'Shared',
                lastName: 'Parent',
                updatedAt: new Date(2000),
                email: 'duplicate@example.com',
                isMemberTaxDependent: true,
                createdAt: new Date(1500),
            });
            const familyMemberParent = Parent.create({
                id: duplicate2.id,
                firstName: 'Shared',
                lastName: 'Parent',
                updatedAt: new Date(3000),
                email: 'latest@example.com',
                isMemberTaxDependent: false,
                createdAt: new Date(1500),
            });
            const memberWithDuplicates = MemberDetails.create({
                firstName: 'Member with duplicates',
                parents: [duplicate1, duplicate2],
            });
            const familyMember = MemberDetails.create({
                firstName: 'Family member',
                parents: [familyMemberParent],
            });

            MemberDetails.mergeParents([memberWithDuplicates, familyMember]);

            expect(memberWithDuplicates.parents).toHaveLength(1);
            expect(familyMember.parents).toHaveLength(1);
            expect(memberWithDuplicates.parents[0].email).toBe('latest@example.com');
            expect(familyMember.parents[0].email).toBe('latest@example.com');
            expect(memberWithDuplicates.parents[0].isMemberTaxDependent).toBe(true);
            expect(familyMember.parents[0].isMemberTaxDependent).toBe(false);
        });

        test('selects the most recently reviewed duplicate regardless of array order', () => {
            const parent = Parent.create({
                firstName: 'Duplicate',
                lastName: 'Parent',
                updatedAt: new Date(3000),
                isMemberTaxDependent: null,
                createdAt: new Date(500),
            });
            const oldestDuplicate = Parent.create({
                id: parent.id,
                firstName: 'Duplicate',
                lastName: 'Parent',
                updatedAt: new Date(1000),
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });
            const middleDuplicate = Parent.create({
                id: parent.id,
                firstName: 'Duplicate',
                lastName: 'Parent',
                updatedAt: new Date(2000),
                isMemberTaxDependent: false,
                createdAt: new Date(500),
            });
            const member = MemberDetails.create({
                firstName: 'Member',
                parents: [parent, oldestDuplicate, middleDuplicate],
            });

            MemberDetails.mergeParents([member]);

            expect(member.parents).toHaveLength(1);
            expect(member.parents[0].isMemberTaxDependent).toBeNull();
        });

        test('keeps isMemberTaxDependent isolated for multiple duplicate parent groups', () => {
            const mother1 = Parent.create({
                firstName: 'Mother',
                lastName: 'Parent',
                updatedAt: new Date(1000),
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });
            const mother2 = Parent.create({
                id: mother1.id,
                firstName: 'Mother',
                lastName: 'Parent',
                updatedAt: new Date(3000),
                isMemberTaxDependent: false,
                createdAt: new Date(500),
            });
            const father1 = Parent.create({
                firstName: 'Father',
                lastName: 'Parent',
                updatedAt: new Date(1000),
                isMemberTaxDependent: false,
                createdAt: new Date(500),
            });
            const father2 = Parent.create({
                firstName: 'Father',
                lastName: 'Parent',
                updatedAt: new Date(3000),
                isMemberTaxDependent: true,
                createdAt: new Date(1500),
            });
            const familyMother = Parent.create({
                id: mother1.id,
                firstName: 'Mother',
                lastName: 'Parent',
                updatedAt: new Date(2000),
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });
            const familyFather = Parent.create({
                id: father1.id,
                firstName: 'Father',
                lastName: 'Parent',
                updatedAt: new Date(2000),
                isMemberTaxDependent: null,
                createdAt: new Date(500),
            });
            const memberWithDuplicates = MemberDetails.create({
                firstName: 'Member with duplicates',
                parents: [mother1, mother2, father1, father2],
            });
            const familyMember = MemberDetails.create({
                firstName: 'Family member',
                parents: [familyMother, familyFather],
            });

            MemberDetails.mergeParents([memberWithDuplicates, familyMember]);

            expect(memberWithDuplicates.parents).toHaveLength(2);
            expect(familyMember.parents).toHaveLength(2);
            expect(
                memberWithDuplicates.parents.find((parent) => parent.firstName === 'Mother')
                    ?.isMemberTaxDependent,
            ).toBe(false);
            expect(
                memberWithDuplicates.parents.find((parent) => parent.firstName === 'Father')
                    ?.isMemberTaxDependent,
            ).toBe(true);
            expect(
                familyMember.parents.find((parent) => parent.firstName === 'Mother')
                    ?.isMemberTaxDependent,
            ).toBe(true);
            expect(
                familyMember.parents.find((parent) => parent.firstName === 'Father')
                    ?.isMemberTaxDependent,
            ).toBeNull();
        });

        test('keeps merged parents as independent objects between family members', () => {
            const parent1 = Parent.create({
                firstName: 'Shared',
                lastName: 'Parent',
                updatedAt: new Date(1000),
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });
            const parent2 = Parent.create({
                id: parent1.id,
                firstName: 'Updated',
                lastName: 'Parent',
                updatedAt: new Date(2000),
                isMemberTaxDependent: false,
                createdAt: new Date(500),
            });
            const member1 = MemberDetails.create({ firstName: 'Member 1', parents: [parent1] });
            const member2 = MemberDetails.create({ firstName: 'Member 2', parents: [parent2] });

            MemberDetails.mergeParents([member1, member2]);

            expect(member1.parents[0]).not.toBe(member2.parents[0]);
            member1.parents[0].firstName = 'Only member 1';
            member1.parents[0].isMemberTaxDependent = null;
            expect(member2.parents[0].firstName).toBe('Updated');
            expect(member2.parents[0].isMemberTaxDependent).toBe(false);
        });

        test('keeps isMemberTaxDependent isolated when parent overrides are disabled', () => {
            const parent1 = Parent.create({
                firstName: 'Shared',
                lastName: 'Parent',
                updatedAt: new Date(1000),
                email: 'old@example.com',
                isMemberTaxDependent: true,
                createdAt: new Date(500),
            });
            const parent2 = Parent.create({
                id: parent1.id,
                firstName: 'Shared',
                lastName: 'Parent',
                updatedAt: new Date(2000),
                email: 'new@example.com',
                isMemberTaxDependent: null,
                createdAt: new Date(500),
            });
            const member1 = MemberDetails.create({ firstName: 'Member 1', parents: [parent1] });
            const member2 = MemberDetails.create({ firstName: 'Member 2', parents: [parent2] });

            MemberDetails.mergeParents([member1, member2], false);

            expect(member1.parents[0].isMemberTaxDependent).toBe(true);
            expect(member2.parents[0].isMemberTaxDependent).toBeNull();
        });
    });

    describe('Should correctly merge UitpasNumberDetails', () => {
        const cases: {
            details1: MemberDetails;
            details2: MemberDetails;
            expectedUitpasNumber: string;
        }[] = [
            {
                details1: MemberDetails.create({
                    firstName: 'Member 1',
                    uitpasNumberDetails: UitpasNumberDetails.create({
                        uitpasNumber: '12345678',
                        socialTariff: UitpasSocialTariff.create({
                            status: UitpasSocialTariffStatus.Unknown,
                            endDate: null,
                            updatedAt: new Date(2000, 0, 1),
                        }),
                    }),
                }),
                details2: MemberDetails.create({
                    firstName: 'Member 2',
                    uitpasNumberDetails: UitpasNumberDetails.create({
                        uitpasNumber: '87654321',
                        socialTariff: UitpasSocialTariff.create({
                            status: UitpasSocialTariffStatus.Active,
                            endDate: new Date(2023, 0, 1),
                            updatedAt: new Date(2000, 0, 2),
                        }),
                    }),
                }),
                expectedUitpasNumber: '87654321',
            },
            {
                details1: MemberDetails.create({
                    firstName: 'Member 1',
                    uitpasNumberDetails: UitpasNumberDetails.create({
                        uitpasNumber: '12345678',
                        socialTariff: UitpasSocialTariff.create({
                            status: UitpasSocialTariffStatus.Unknown,
                            endDate: null,
                            updatedAt: new Date(2000, 0, 1),
                        }),
                    }),
                }),
                details2: MemberDetails.create({
                    firstName: 'Member 2',
                    uitpasNumberDetails: UitpasNumberDetails.create({
                        uitpasNumber: '87654321',
                        socialTariff: UitpasSocialTariff.create({
                            status: UitpasSocialTariffStatus.Active,
                            endDate: new Date(2023, 0, 1),
                            updatedAt: new Date(1999, 11, 31),
                        }),
                    }),
                }),
                expectedUitpasNumber: '12345678',
            },
            {
                details1: MemberDetails.create({
                    firstName: 'Member 1',
                }),
                details2: MemberDetails.create({
                    firstName: 'Member 2',
                    uitpasNumberDetails: UitpasNumberDetails.create({
                        uitpasNumber: '87654321',
                        socialTariff: UitpasSocialTariff.create({
                            status: UitpasSocialTariffStatus.Active,
                            endDate: new Date(2023, 0, 1),
                            updatedAt: new Date(1999, 11, 31),
                        }),
                    }),
                }),
                expectedUitpasNumber: '87654321',
            },
        ];

        cases.forEach(({ details1, details2, expectedUitpasNumber }, index) => {
            test(`Case ${index + 1}`, () => {
                // act
                details1.merge(details2);

                // assert
                expect(details1.uitpasNumberDetails?.uitpasNumber).toBe(expectedUitpasNumber);
            });
        });
    });

    describe('uitpasNumber (version 306) upgrade to uitpasNumberDetails', () => {
        test('should upgrade uitpasNumber to uitpasNumberDetails', () => {
            const data = {
                firstName: 'Test',
                lastName: 'Test',
                uitpasNumber: '12345678',
            };

            const objectData = new ObjectData(data, { version: 306 });
            const decoded = objectData.decode(MemberDetails);

            expect(decoded).toMatchObject({
                uitpasNumberDetails: {
                    uitpasNumber: '12345678',
                    socialTariff: {
                        status: UitpasSocialTariffStatus.Unknown,
                        endDate: null,
                    },
                },
            });
        });

        test('should stay null if null', () => {
            const data = {
                firstName: 'Test',
                lastName: 'Test',
                uitpasNumber: null,
            };

            const objectData = new ObjectData(data, { version: 306 });
            const decoded = objectData.decode(MemberDetails);

            expect(decoded).toMatchObject({
                uitpasNumberDetails: null,
            });
        });
    });

    describe('uitpasNumberDetails downgrade to uitpasNumber (version 306)', () => {
        test('should upgrade uitpasNumber to uitpasNumberDetails', () => {
            const memberDetails = MemberDetails.create({
                firstName: 'Test',
                lastName: 'Test',
                uitpasNumberDetails: UitpasNumberDetails.create({
                    uitpasNumber: '12345678',
                    socialTariff: UitpasSocialTariff.create({
                        status: UitpasSocialTariffStatus.Unknown,
                        endDate: null,
                    }),
                }),
            });

            const encoded = memberDetails.encode({ version: 306 });

            expect(encoded).toMatchObject({
                uitpasNumber: '12345678',
            });
        });

        test('should stay null if null', () => {
            const memberDetails = MemberDetails.create({
                firstName: 'Test',
                lastName: 'Test',
                uitpasNumberDetails: null,
            });

            const encoded = memberDetails.encode({ version: 306 });

            expect(encoded).toMatchObject({
                uitpasNumber: null,
            });
        });
    });
});

describe('getMatchingError', () => {
    const createGroup = () =>
        Group.create({
            organizationId: 'organization',
            periodId: 'period',
            settings: GroupSettings.create({
                startDate: new Date('2026-09-01T10:00:00Z'),
                endDate: new Date('2027-08-31T10:00:00Z'),
                minAge: 6,
                maxAge: 10,
            }),
        });

    test('A member that is too old does not get the too young description', () => {
        const group = createGroup();
        const tooYoung = MemberDetails.create({
            firstName: 'Robot',
            birthDay: new Date('2022-05-01T10:00:00Z'),
        }).getMatchingError(group);
        const tooOld = MemberDetails.create({
            firstName: 'Robot',
            birthDay: new Date('2012-05-01T10:00:00Z'),
        }).getMatchingError(group);

        expect(tooYoung?.message).toBe($t('%qX'));
        expect(tooOld?.message).toBe($t('%qY'));
        expect(tooOld?.description).toBe($t('%a9g'));
        expect(tooOld?.description).not.toBe(tooYoung?.description);
    });

    test('A member within the age range has no error', () => {
        const details = MemberDetails.create({
            firstName: 'Robot',
            birthDay: new Date('2018-05-01T10:00:00Z'),
        });
        expect(details.getMatchingError(createGroup())).toBeNull();
    });
});

describe('cleanData', () => {
    function inTimezone(timezone: string, run: () => void) {
        const original = process.env.TZ;
        process.env.TZ = timezone;
        try {
            run();
        } finally {
            if (original === undefined) {
                delete process.env.TZ;
            } else {
                process.env.TZ = original;
            }
        }
    }

    test('keeps a volgjaar that differs from the birth year in Brussels, also on a server in UTC', () => {
        inTimezone('UTC', () => {
            // Midnight of 1 January 2016 in Brussels is still 2015 in UTC
            const details = MemberDetails.create({
                firstName: 'Jan',
                birthDay: new Date('2015-12-31T23:00:00.000Z'),
                trackingYear: 2015,
            });
            details.cleanData();

            expect(details.trackingYear).toBe(2015);
            expect(details.trackedBirthYear).toBe(2015);
        });
    });

    /**
     * The address of an adult becomes an account. The database compares account addresses
     * without accents, so an unchecked address would be linked to the account of someone else.
     */
    test.each([
        ['an adult', new Date('1990-01-01T12:00:00.000Z')],
        ['a child', new Date(Date.now() - 1000 * 60 * 60 * 24 * 365 * 10)],
    ])('removes an invalid email address of %s', (_, birthDay) => {
        for (const email of ['jöhn@example.com', 'john@exämple.com', 'no-address']) {
            const details = MemberDetails.create({ firstName: 'Jan', birthDay, email });
            details.cleanData();

            expect(details.email).toBe(null);
        }
    });

    test('lowercases and trims the email address of an adult', () => {
        const details = MemberDetails.create({
            firstName: 'Jan',
            birthDay: new Date('1990-01-01T12:00:00.000Z'),
            email: ' John@Example.com ',
        });
        details.cleanData();

        expect(details.email).toBe('john@example.com');
    });

    test('keeps the email address of an adult that a parent also has', () => {
        const details = MemberDetails.create({
            firstName: 'Jan',
            birthDay: new Date('1990-01-01T12:00:00.000Z'),
            email: 'shared@example.com',
            parents: [Parent.create({ firstName: 'An', email: 'shared@example.com' })],
        });
        details.cleanData();

        expect(details.email).toBe('shared@example.com');
    });

    test('removes a volgjaar that equals the birth year in Brussels', () => {
        inTimezone('UTC', () => {
            const details = MemberDetails.create({
                firstName: 'Jan',
                birthDay: new Date('2015-12-31T23:00:00.000Z'),
                trackingYear: 2016,
            });
            details.cleanData();

            expect(details.trackingYear).toBe(null);
            expect(details.trackedBirthYear).toBe(2016);
        });
    });
});
