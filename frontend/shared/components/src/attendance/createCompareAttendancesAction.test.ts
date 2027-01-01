import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PlatformMember } from '@stamhoofd/structures';
import { Organization, Platform } from '@stamhoofd/structures';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { afterEach, expect, test, vi } from 'vitest';
import { createCompareAttendancesAction } from './createCompareAttendancesAction.ts';

afterEach(() => {
    vi.restoreAllMocks();
});

function create({ flag = true, organization = Organization.create({}) as Organization | null } = {}) {
    const platform = Platform.create({});
    platform.config.featureFlags = flag ? [attendanceFeatureFlag] : [];
    const present = vi.fn().mockResolvedValue(undefined);
    const actions = createCompareAttendancesAction<{ id: string }>({
        context: { organization } as SessionContext,
        platform,
        present,
        getMembers: rows => rows as PlatformMember[],
    });
    return { actions, present };
}

const createRows = (count: number) => Array.from({ length: count }, (_, index) => ({ id: index.toString() }));

test('is only for an organization that uses attendance', () => {
    expect(create().actions).toHaveLength(1);
    expect(create({ flag: false }).actions).toHaveLength(0);
    expect(create({ organization: null }).actions).toHaveLength(0);
});

test('opens at most 200 members, also when they were selected one by one', async () => {
    const { actions, present } = create();
    const toast = vi.spyOn(Toast, 'error').mockReturnValue({ show: () => {} } as Toast);
    await actions[0].handler(createRows(201), false);
    expect(toast).toHaveBeenCalledOnce();
    expect(present).not.toHaveBeenCalled();

    await actions[0].handler(createRows(200), false);
    expect(present).toHaveBeenCalledOnce();
});
