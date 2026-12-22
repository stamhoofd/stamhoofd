import { Parent, ParentType } from '@stamhoofd/structures';
import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STErrorsDefault from '../../../errors/STErrorsDefault.vue';
import STInputBox from '../../../inputs/STInputBox.vue';
import SaveView from '../../../navigation/SaveView.vue';
import { createTaxCertificateMember } from '../../testing/createTaxCertificateMember';
import EditParentView from './EditParentView.vue';

function renderView({ alternativeEmails = [] }: { alternativeEmails?: string[] } = {}) {
    const { member, organization } = createTaxCertificateMember();
    member.patchedMember.details.firstName = 'Lotte';

    const parent = Parent.create({
        firstName: 'An',
        lastName: 'Peeters',
        type: ParentType.Mother,
        email: 'an@voorbeeld.test',
        alternativeEmails,
    });

    return render(EditParentView, {
        props: {
            member,
            parent,
            isNew: true,
        },
        global: {
            components: { SaveView, STErrorsDefault, STInputBox },
            provide: {
                $context: {
                    auth: {
                        canAccessPlatformMember: () => false,
                        hasFullAccess: () => false,
                        hasPlatformFullAccess: () => false,
                        getPermissionsForOrganization: () => null,
                    },
                    organization,
                    user: null,
                },
                stamhoofd_app: 'registration',
                reactive_navigation_pop: vi.fn(),
                reactive_navigation_dismiss: vi.fn(),
                reactive_navigation_present: vi.fn(),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                } as any,
            },
            directives: {
                'format-input': {},
                'tooltip': {},
            },
        },
    });
}

describe('login hint in the member portal', () => {
    test('names the parent first and the member second', () => {
        const { container } = renderView();

        expect(container.textContent).toContain('An kan inloggen of registreren op het ingevoerde e-mailadres en krijgt dan automatisch toegang tot de gegevens van Lotte');
    });

    test('names the parent first and the member second with multiple email addresses', () => {
        const { container } = renderView({ alternativeEmails: ['an.peeters@voorbeeld.test'] });

        expect(container.textContent).toContain('An kan inloggen of registreren op één van de ingevoerde e-mailadressen en krijgt dan automatisch toegang tot de gegevens van Lotte');
    });
});
