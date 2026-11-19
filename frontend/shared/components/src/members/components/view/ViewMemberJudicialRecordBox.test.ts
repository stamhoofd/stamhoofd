import { judicialRecordFeatureFlag, JudicialRecordReviewDecision, JudicialRecordReviewDetails, JudicialRecordReviewedBy, MemberDetails, MemberJudicialRecord, MemberResponsibility, MemberResponsibilityRecord, MemberWithRegistrationsBlob, Organization, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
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

    const organization = Organization.create({ name: 'KSA Sint-Jan' });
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
    const hasAccessRight = (right: AccessRight) => right === AccessRight.MemberViewJudicialRecord && (options.hasViewRight ?? true);
    const isOwnMember = () => options.isOwnMember ?? false;
    const present = vi.fn().mockResolvedValue(undefined);

    render(ViewMemberJudicialRecordBox, {
        props: { member },
        global: {
            components: { STList, STListItem },
            provide: {
                $context: {
                    auth: { hasAccessRight, isOwnMember },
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

test('offers to upload for a member whose extract is required', () => {
    renderBox();

    expect(uploadButton()?.textContent).toContain('Uploaden voor Lotte');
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

test('names the status once, and says when it was last checked', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.UnderReview,
        hasDocument: true,
    }) });

    const text = document.body.textContent ?? '';

    expect(text).toContain('Wordt beoordeeld');
    expect(text.indexOf('Wordt beoordeeld')).toBe(text.lastIndexOf('Wordt beoordeeld'));

    // Nobody has checked it, so there is nothing to say about a last check
    expect(text).not.toContain('Gecontroleerd');
});

test('shows the comment the reviewer wrote down', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.ConditionallyAccepted,
        reviewedAt: new Date(2026, 0, 15),
        comment: 'Niet autorijden met leden.',
    }) });

    expect(document.body.textContent).toContain('Niet autorijden met leden.');
});

test('offers to upload again after a rejection for now', () => {
    renderBox({ judicialRecord: MemberJudicialRecord.create({
        reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected,
        reviewedAt: new Date(2026, 0, 15),
    }) });

    expect(document.body.textContent).toContain('Tijdelijk afgekeurd');
    expect(uploadButton()?.textContent).toContain('Uploaden voor Lotte');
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
