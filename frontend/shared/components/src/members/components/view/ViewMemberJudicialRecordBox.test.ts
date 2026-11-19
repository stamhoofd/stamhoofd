import { judicialRecordFeatureFlag, MemberDetails, MemberResponsibility, MemberResponsibilityRecord, MemberWithRegistrationsBlob, Organization, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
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
};

function createMember({ minimumAge = 18, birthDay = new Date(1990, 0, 1) }: MemberOptions = {}) {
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

function renderBox(options: MemberOptions = {}) {
    const { member, platform, organization } = createMember(options);

    // The status is behind a right of its own; a member reads their own file without it.
    const present = vi.fn().mockResolvedValue(undefined);

    render(ViewMemberJudicialRecordBox, {
        props: { member },
        global: {
            components: { STList, STListItem },
            provide: {
                $context: {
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

test('shows the status even when no extract is required', () => {
    renderBox({ birthDay: new Date(2020, 0, 1) });

    expect(document.body.textContent).toContain('Niet vereist');
});

test('the block disappears when no responsibility asks for an extract', () => {
    renderBox({ minimumAge: null });

    expect(document.body.textContent).not.toContain('Uittreksel strafregister');
});
