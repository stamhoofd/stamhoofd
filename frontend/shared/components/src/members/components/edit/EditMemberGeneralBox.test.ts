import type { MemberDetails } from '@stamhoofd/structures';
import { BooleanStatus, File, Image, OrganizationPrivateMetaData, Platform } from '@stamhoofd/structures';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { Language } from '@stamhoofd/types/Language';
import { expect, test } from 'vitest';
import { nextTick } from 'vue';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import Checkbox from '#inputs/Checkbox.vue';
import STListItem from '#layout/STListItem.vue';
import STErrorsDefault from '../../../errors/STErrorsDefault.vue';
import { Validator } from '../../../errors/Validator';
import Radio from '../../../inputs/Radio.vue';
import STInputBox from '../../../inputs/STInputBox.vue';
import type { TaxCertificateMemberOptions } from '../../testing/createTaxCertificateMember';
import { createTaxCertificateMember } from '../../testing/createTaxCertificateMember';
import EditMemberGeneralBox from './EditMemberGeneralBox.vue';

function renderBox(options: TaxCertificateMemberOptions & { featureFlags?: string[]; app?: string; impersonated?: boolean; hasAttendance?: boolean; details?: Partial<Pick<MemberDetails, 'nickname' | 'showInAttendances' | 'profilePicture' | 'profilePictureConsent'>> } = {}) {
    const { member, organization } = createTaxCertificateMember(options);
    organization.language = Language.Dutch;
    organization.hasAttendance = options.hasAttendance ?? false;
    Object.assign(member.member.details, options.details);
    organization.privateMeta = OrganizationPrivateMetaData.create({ featureFlags: options.featureFlags ?? [] });

    render(EditMemberGeneralBox, {
        props: {
            member,
            validator: new Validator(),
        },
        global: {
            components: {
                Radio,
                Checkbox,
                STErrorsDefault,
                STInputBox,
                STListItem,
            },
            provide: {
                $context: {
                    auth: {
                        canAccessPlatformMember: () => true,
                        hasFullAccess: () => true,
                        hasPlatformFullAccess: () => true,
                    },
                    organization,
                    platform: Platform.create({}),
                    user: options.impersonated ? { impersonatedBy: { id: 'admin', email: 'admin@example.com' }, members: { members: [] } } : null,
                },
                stamhoofd_app: options.app ?? 'dashboard',
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    formatDate: (date: Date) => date.toISOString(),
                } as any,
            },
            directives: {
                'format-input': {},
                'tooltip': {},
            },
        },
    });

    return { member };
}

function memberNumberInput(): HTMLInputElement | null {
    return document.querySelector<HTMLInputElement>('input[data-testid="member-number-input"]');
}

function nationalRegisterNumberInput(): HTMLInputElement | null {
    return document.querySelector<HTMLInputElement>('input[data-testid="member-nrn-input"]');
}

test('asks the national register number when the organization collects it', () => {
    renderBox({ taxCertificates: false, nationalRegisterNumberEnabled: true });

    expect(nationalRegisterNumberInput()).not.toBeNull();
});

test('a stored number stays editable when the organization stopped collecting it', () => {
    renderBox({ taxCertificates: false, nationalRegisterNumber: '15.04.20-001.62' });

    expect(nationalRegisterNumberInput()?.value).toBe('15.04.20-001.62');
});

test('leaves the number to the tax certificate section when that is collected', () => {
    renderBox({ taxCertificates: true, nationalRegisterNumberEnabled: true });

    expect(nationalRegisterNumberInput()).toBeNull();
});

test('does not ask the number of a new member yet', () => {
    renderBox({ taxCertificates: false, nationalRegisterNumberEnabled: true, isNew: true });

    expect(nationalRegisterNumberInput()).toBeNull();
});

test('hides the member number without the feature flag', () => {
    renderBox();

    expect(memberNumberInput()).toBeNull();
});

test('hides the member number for members editing their own data', () => {
    renderBox({ featureFlags: ['edit-member-number'], app: 'registration' });

    expect(memberNumberInput()).toBeNull();
});

test('admins can set a member number when the member has none', async () => {
    const { member } = renderBox({ featureFlags: ['edit-member-number'] });

    const input = memberNumberInput()!;
    expect(input.value).toBe('');

    await userEvent.fill(input, ' 12345 ');
    expect(member.patchedMember.details.memberNumber).toBe('12345');
});

test('clearing the member number removes it', async () => {
    const { member } = renderBox({ featureFlags: ['edit-member-number'] });
    member.addDetailsPatch({ memberNumber: '12345' });

    await userEvent.clear(memberNumberInput()!);
    expect(member.patchedMember.details.memberNumber).toBeNull();
});

const nicknameInput = () => document.querySelector<HTMLInputElement>('[data-testid="member-nickname-input"]');
const visibilityCheckbox = () => document.querySelector<HTMLInputElement>('[data-testid="member-show-in-attendances"] input');

const pictureCheckbox = () => document.querySelector<HTMLInputElement>('[data-testid="member-show-picture"] input');
const profilePicture = Image.create({ source: new File({ id: 'a', server: 'https://example.com', path: 'a', size: 1 }) });
const details = { nickname: 'Bever', showInAttendances: BooleanStatus.create({ value: true }) };

test('only has a nickname and visibility where attendance is turned on', () => {
    renderBox({ details });

    expect(nicknameInput()).toBeNull();
    expect(visibilityCheckbox()).toBeNull();
});

test('only asks the visibility of someone who chose before', () => {
    renderBox({ featureFlags: [attendanceFeatureFlag] });

    expect(nicknameInput()).not.toBeNull();
    expect(visibilityCheckbox()).toBeNull();
});

test('an administrator can only make a member anonymous', async () => {
    const { member } = renderBox({ featureFlags: [attendanceFeatureFlag, profilePictureFeatureFlag], details: { ...details, profilePicture } });
    expect(pictureCheckbox()).toBeNull();
    visibilityCheckbox()!.click();
    await nextTick();
    expect(member.patchedMember.details.showInAttendances?.value).toBe(false);
});

test('an administrator does not see the choice of an anonymous member', () => {
    renderBox({ featureFlags: [attendanceFeatureFlag], details: { showInAttendances: BooleanStatus.create({ value: false }) } });
    expect(visibilityCheckbox()).toBeNull();
});

test('a member chooses whether others see the picture, separately from the name', async () => {
    // Members can't read the feature flags
    const { member } = renderBox({ app: 'registration', hasAttendance: true, details: { ...details, profilePicture } });
    // Replaced by an administrator
    expect(pictureCheckbox()!.checked).toBe(false);
    pictureCheckbox()!.click();
    await nextTick();
    expect(member.patchedMember.details.pictureConsent).toBe(true);

    visibilityCheckbox()!.click();
    await nextTick();
    expect(pictureCheckbox()).toBeNull();
});

test('turning on the visibility also saves that the picture stays hidden', async () => {
    const { member } = renderBox({ app: 'registration', hasAttendance: true, featureFlags: [profilePictureFeatureFlag], details: { showInAttendances: BooleanStatus.create({ value: false }), profilePicture } });
    visibilityCheckbox()!.click();
    await nextTick();
    expect(pictureCheckbox()!.checked).toBe(false);
    expect(member.patchedMember.details.pictureConsent).toBe(false);
});

test('an administrator who looks at the account can not agree', () => {
    renderBox({ app: 'registration', impersonated: true, hasAttendance: true, featureFlags: [profilePictureFeatureFlag], details: { ...details, profilePicture } });
    expect(visibilityCheckbox()).not.toBeNull();
    expect(pictureCheckbox()).toBeNull();
});

test('a member can replace the nickname and change who sees them', async () => {
    // Members can't read the feature flags
    const { member } = renderBox({ app: 'registration', hasAttendance: true, details });

    await userEvent.clear(nicknameInput()!);
    expect(member.patchedMember.details.nickname).toBeNull();
    await userEvent.fill(nicknameInput()!, 'Otter');
    expect(member.patchedMember.details.nickname).toBe('Otter');

    expect(visibilityCheckbox()!.checked).toBe(true);
    visibilityCheckbox()!.click();
    await nextTick();
    expect(member.patchedMember.details.showInAttendances?.value).toBe(false);
});
