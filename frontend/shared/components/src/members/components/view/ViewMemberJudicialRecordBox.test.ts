import { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import { Group, GroupPrice, GroupSettings, judicialRecordFeatureFlag, JudicialRecordReviewDecision, JudicialRecordReviewDetails, JudicialRecordReviewedBy, MemberDetails, MemberJudicialRecord, MemberResponsibility, MemberResponsibilityRecord, MemberWithRegistrationsBlob, Organization, OrganizationPrivateMetaData, OrganizationTag, Permissions, Platform, PlatformFamily, PlatformMember, Registration, ResourcePermissions, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { reactive } from 'vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import ViewMemberJudicialRecordBox from './ViewMemberJudicialRecordBox.vue';

type MemberOptions = {
    /** Null leaves the platform with a responsibility that never asks for an extract. */
    minimumAge?: number | null;
    birthDay?: Date;
    judicialRecord?: MemberJudicialRecord | null;
};

function createMember({ minimumAge = 18, birthDay = new Date(1990, 0, 1), judicialRecord = null }: MemberOptions = {}) {
    const responsibility = MemberResponsibility.create({
        name: 'Leiding',
        judicialRecordMinimumAge: minimumAge,
    });

    const platform = Platform.create({});
    platform.config.featureFlags.push(judicialRecordFeatureFlag);
    platform.config.responsibilities.push(responsibility);

    const organization = Organization.create({
        name: 'KSA Sint-Jan',
        privateMeta: OrganizationPrivateMetaData.create({ featureFlags: [judicialRecordFeatureFlag] }),
    });
    const family = new PlatformFamily({ platform, contextOrganization: organization });

    const blob = MemberWithRegistrationsBlob.create({
        organizationId: organization.id,
        details: MemberDetails.create({
            firstName: 'Lotte',
            lastName: 'Peeters',
            birthDay,
        }),
    });
    blob.judicialRecord = judicialRecord;
    blob.responsibilities.push(MemberResponsibilityRecord.create({
        memberId: blob.id,
        organizationId: organization.id,
        responsibilityId: responsibility.id,
        startDate: new Date(2020, 0, 1),
    }));

    const member = new PlatformMember({ family, member: blob });
    family.add(member);

    return { member: reactive(member) as unknown as PlatformMember, platform, organization };
}

function renderBox(options: MemberOptions & { hasViewRight?: boolean; isOwnMember?: boolean } = {}) {
    const { member, platform, organization } = createMember(options);

    // The status is behind a right of its own; a member reads their own file without it.
    const hasMemberAccessRight = (_member: PlatformMember, right: AccessRight) => right === AccessRight.MemberViewJudicialRecord && (options.hasViewRight ?? true);
    const isOwnMember = () => options.isOwnMember ?? false;

    return mountBox({ member, platform, organization, auth: { hasMemberAccessRight, isOwnMember } });
}

function mountBox({ member, platform, organization, auth }: { member: PlatformMember; platform: Platform; organization: Organization | null; auth: unknown }) {
    const present = vi.fn().mockResolvedValue(undefined);

    render(ViewMemberJudicialRecordBox, {
        props: { member },
        global: {
            components: { STList, STListItem },
            provide: {
                $context: {
                    auth,
                    organization,
                    platform,
                },
                reactive_navigation_present: present,
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                } as any,
            },
        },
    });

    return { member, present };
}

function uploadButton(): HTMLButtonElement | null {
    return document.querySelector<HTMLButtonElement>('button[data-testid="judicial-record-upload"]');
}

test('offers to upload for a member whose extract is required, inside the status it answers', () => {
    renderBox();

    // The row itself is what is clicked, with no button of its own inside it
    expect(uploadButton()?.classList.contains('st-list-item')).toBe(true);
    expect(uploadButton()?.textContent).toContain('Ontbrekend');
    expect(uploadButton()?.querySelector('.icon.upload')).not.toBeNull();
    expect(uploadButton()?.querySelector('button')).toBeNull();
});

test('shows nothing at all without the right to read the status', () => {
    renderBox({ hasViewRight: false });

    expect(document.body.textContent).not.toContain('Uittreksel strafregister');
    expect(uploadButton()).toBeNull();
});

test('a member reads their own file without the right', () => {
    renderBox({ hasViewRight: false, isOwnMember: true });

    expect(document.body.textContent).toContain('Uittreksel strafregister');
    expect(uploadButton()).not.toBeNull();
});

/**
 * A platform admin, outside any organization, whose right to read the status was granted for the tag of the
 * organization the member is registered with. That right only arrives on that organization's permissions.
 */
function renderForTagAdmin({ tagGrantsViewRight }: { tagGrantsViewRight: boolean }) {
    const { member, platform, organization } = createMember();

    const tag = OrganizationTag.create({ name: 'Gewest Gent' });
    platform.config.tags.push(tag);
    organization.meta.tags = [tag.id];

    member.member.organizationId = null;
    const registeredAt = new Date(2025, 8, 1);
    member.member.registrations.push(Registration.create({
        registeredAt,
        startDate: registeredAt,
        organizationId: organization.id,
        groupPrice: GroupPrice.create({}),
        group: Group.create({
            organizationId: organization.id,
            settings: GroupSettings.create({}),
            periodId: 'period',
        }),
    }));

    const user = UserWithMembers.create({
        email: 'gewest@example.com',
        permissions: UserPermissions.create({
            globalPermissions: Permissions.create({
                resources: new Map([[
                    PermissionsResourceType.OrganizationTags,
                    new Map([[tag.id, ResourcePermissions.create({
                        level: PermissionLevel.Read,
                        accessRights: tagGrantsViewRight ? [AccessRight.MemberViewJudicialRecord] : [],
                    })]]),
                ]]),
            }),
        }),
    });

    return mountBox({ member, platform, organization: null, auth: new ContextPermissions(user, null, platform) });
}

test('a platform admin reads the status through the tag of the member\'s organization', () => {
    TestUtils.setEnvironment('userMode', 'platform');
    renderForTagAdmin({ tagGrantsViewRight: true });

    expect(document.body.textContent).toContain('Uittreksel strafregister');
    expect(uploadButton()).not.toBeNull();
});

test('a platform admin whose tag does not carry the right does not see the status', () => {
    TestUtils.setEnvironment('userMode', 'platform');
    renderForTagAdmin({ tagGrantsViewRight: false });

    expect(document.body.textContent).not.toContain('Uittreksel strafregister');
    expect(uploadButton()).toBeNull();
});

test('does not offer to upload while no extract is required', () => {
    renderBox({ birthDay: new Date(2020, 0, 1) });

    expect(uploadButton()).toBeNull();
});

test('shows the status even when no extract is required', () => {
    renderBox({ birthDay: new Date(2020, 0, 1) });

    expect(document.body.textContent).toContain('Niet vereist');
});

test('the block disappears when no responsibility asks for an extract', () => {
    renderBox({ minimumAge: null });

    expect(document.body.textContent).not.toContain('Uittreksel strafregister');
});

test('says the organization or the platform decided, for a reader without the reviewer details', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.Ok,
        reviewedAt: new Date(2026, 0, 15),
        reviewedBy: JudicialRecordReviewedBy.Platform,
    }) });

    expect(document.body.textContent).toContain('Door de koepel');
    expect(document.body.textContent).not.toContain('Wouter');
});

test('names the reviewer of the last check when it may be read', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.Ok,
        reviewedAt: new Date(2026, 0, 15),
        reviewDetails: JudicialRecordReviewDetails.create({ name: 'Wouter' }),
    }) });

    expect(document.body.textContent).toContain('Wouter');
});

test('names the day of the check once, in the description', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.Ok,
        reviewedAt: new Date(2026, 0, 15),
        reviewedBy: JudicialRecordReviewedBy.Organization,
    }) });

    const text = document.body.textContent ?? '';

    expect(text).toContain('Door de organisatie');
    expect(text.split('Gecontroleerd op').length).toBe(2);
});

test('names nobody for a decision the status no longer rests on', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.Ok,
        reviewedAt: new Date(2015, 0, 15),
        reviewedBy: JudicialRecordReviewedBy.Platform,
    }) });

    expect(document.body.textContent).toContain('Ontbrekend');
    expect(document.body.textContent).not.toContain('Door de koepel');
});

test('names the status once, and says when it was last checked', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.UnderReview,
        hasDocument: true,
    }) });

    const text = document.body.textContent ?? '';

    expect(text).toContain('In beoordeling');
    expect(text.indexOf('In beoordeling')).toBe(text.lastIndexOf('In beoordeling'));

    // Nobody has checked it, so there is nothing to say about a last check
    expect(text).not.toContain('Gecontroleerd');
});

test('shows the comment the reviewer wrote down', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected,
        deliveredAt: new Date(2026, 0, 10),
        reviewedAt: new Date(2026, 0, 15),
        comment: 'Dit is het verkeerde model.',
    }) });

    expect(document.body.textContent).toContain('Dit is het verkeerde model.');
});

test('offers to upload again after a rejection for now', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected,
        deliveredAt: new Date(2026, 0, 10),
        reviewedAt: new Date(2026, 0, 15),
    }) });

    expect(uploadButton()?.textContent).toContain('Ontbrekend (foutief document)');
    expect(uploadButton()?.querySelector('.icon.upload')).not.toBeNull();
});

test('opens the delivery flow on behalf of the member', async () => {
    const { present, member } = renderBox();

    await userEvent.click(uploadButton()!);

    expect(present).toHaveBeenCalledTimes(1);
    const options = present.mock.calls[0][0];
    expect(options.modalDisplayStyle).toBe('popup');

    const root = options.components[0].properties.root;
    const step = await root.properties.promise();
    expect(step.properties.onBehalfOfMember).toBe(true);
    expect(step.properties.member).toBe(member);
    expect(step.properties.stepNumber).toBe(1);
});

test('opens the delivery flow in their own words for a member delivering their own extract', async () => {
    const { present } = renderBox({ isOwnMember: true });

    await userEvent.click(uploadButton()!);

    const root = present.mock.calls[0][0].components[0].properties.root;
    const step = await root.properties.promise();
    expect(step.properties.onBehalfOfMember).toBe(false);
});

test('leaves out the comment of a decision the status no longer rests on', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.Ok,
        deliveredAt: new Date(2000, 0, 10),
        reviewedAt: new Date(2000, 0, 15),
        comment: 'Niet autorijden met leden.',
    }) });

    expect(document.body.textContent).toContain('Ontbrekend');
    expect(document.body.textContent).not.toContain('Niet autorijden met leden.');
});

test('tells a renamed member only that their name changed, and nothing of the extract before it', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.Ok,
        identityMatches: false,
        deliveredAt: new Date(2026, 0, 10),
        reviewedAt: new Date(2026, 0, 15),
        reviewedBy: JudicialRecordReviewedBy.Organization,
        comment: 'Niet autorijden met leden.',
    }) });

    const text = document.body.textContent ?? '';

    expect(text).toContain('Ontbrekend');
    expect(text).toContain('gewijzigd is sinds het vorige uittreksel');
    expect(text).not.toContain('Niet autorijden met leden.');
    expect(text).not.toContain('Door de organisatie');
    expect(text).not.toContain('Gecontroleerd');
});
