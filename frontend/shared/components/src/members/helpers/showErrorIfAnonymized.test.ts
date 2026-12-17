import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PlatformMember } from '@stamhoofd/structures';
import { MemberDetails, MembersBlob, MemberWithRegistrationsBlob, Platform, PlatformFamily } from '@stamhoofd/structures';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { skipAnonymized, skipAnonymizedRegistrations } from './showErrorIfAnonymized';

function createMembers(...anonymized: boolean[]): PlatformMember[] {
    return PlatformFamily.create(MembersBlob.create({
        organizations: [],
        members: anonymized.map((a, i) => MemberWithRegistrationsBlob.create({
            details: MemberDetails.create({ firstName: 'Lid ' + i }),
            anonymizedAt: a ? new Date() : null,
        })),
    }), { platform: Platform.create({}), contextOrganization: null }).members;
}

describe('skipAnonymized', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('skips anonymized members in a selection and says how many', () => {
        const show = vi.spyOn(Toast.prototype, 'show').mockReturnThis();
        const members = createMembers(false, true, true, false);

        const remaining = skipAnonymized(members);

        expect(remaining).toEqual([members[0], members[3]]);
        expect(show).toHaveBeenCalledTimes(1);
        expect((show.mock.contexts[0] as Toast).message).toContain('2');
    });

    it('changes nothing without anonymized members', () => {
        const show = vi.spyOn(Toast.prototype, 'show').mockReturnThis();
        const members = createMembers(false, false);

        expect(skipAnonymized(members)).toBe(members);
        expect(show).not.toHaveBeenCalled();
    });

    it('stops with an error when only anonymized members are selected', () => {
        const show = vi.spyOn(Toast.prototype, 'show').mockReturnThis();

        expect(skipAnonymizedRegistrations(createMembers(true, true))).toBeNull();
        expect(show).toHaveBeenCalledTimes(1);
        expect((show.mock.contexts[0] as Toast).icon).toContain('error');
    });
});
