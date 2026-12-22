import { EmergencyContact, Parent, PropertyFilter } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STErrorsDefault from '../../../errors/STErrorsDefault.vue';
import STInputBox from '../../../inputs/STInputBox.vue';
import SaveView from '../../../navigation/SaveView.vue';
import { createTaxCertificateMember } from '../../testing/createTaxCertificateMember';
import EditEmergencyContactView from './EditEmergencyContactView.vue';

const parentWarning = 'Voeg geen ouders toe als noodcontactpersoon';

function renderView({ parentsEnabled, parents }: { parentsEnabled: boolean; parents?: Parent[] }) {
    const { member, organization } = createTaxCertificateMember({ taxCertificates: false, parents });
    organization.meta.recordsConfiguration.parents = parentsEnabled ? PropertyFilter.createDefault() : null;

    render(EditEmergencyContactView, {
        props: {
            member,
            emergencyContact: EmergencyContact.create({}),
            isNew: true,
        },
        global: {
            components: {
                SaveView,
                STErrorsDefault,
                STInputBox,
            },
            provide: {
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $isMobile: false,
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });
}

function suggestedRelations() {
    return Array.from(document.querySelectorAll('datalist option')).map(option => option.getAttribute('value'));
}

test('asks not to add a parent and does not suggest one when the parents are asked separately', () => {
    renderView({ parentsEnabled: true });

    expect(document.body.textContent).toContain(parentWarning);
    expect(suggestedRelations()).toContain('Buurvrouw');
    expect(suggestedRelations()).not.toContain('Vader');
    expect(suggestedRelations()).not.toContain('Moeder');
    expect(suggestedRelations()).not.toContain('Ouder');
});

test('suggests the parents when they are not asked separately', () => {
    renderView({ parentsEnabled: false });

    expect(document.body.textContent).not.toContain(parentWarning);
    expect(suggestedRelations()).toEqual(expect.arrayContaining(['Vader', 'Moeder', 'Ouder', 'Buurvrouw']));
});

test('does not suggest the parents when the member already has parents', () => {
    renderView({ parentsEnabled: false, parents: [Parent.create({ firstName: 'An', lastName: 'Peeters' })] });

    expect(suggestedRelations()).toContain('Buurvrouw');
    expect(suggestedRelations()).not.toContain('Vader');
    expect(suggestedRelations()).not.toContain('Moeder');
    expect(suggestedRelations()).not.toContain('Ouder');
});

test('the browser does not suggest earlier values for the relation', () => {
    renderView({ parentsEnabled: true });

    expect(document.querySelector('input[name="type"]')?.getAttribute('autocomplete')).toBe('off');
});
