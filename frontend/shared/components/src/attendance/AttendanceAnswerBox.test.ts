import { Event, ImpersonatedBy, Platform, PlatformFamily, UserWithMembers } from '@stamhoofd/structures';
import { MemberEventAttendance, OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import AttendanceAnswerBox from './AttendanceAnswerBox.vue';
import type { MemberEventAttendanceManager } from './useMemberEventAttendance.ts';

test.each([
    { isImpersonated: false, canAnswer: true, isDisabled: false },
    { isImpersonated: false, canAnswer: false, isDisabled: true },
    { isImpersonated: true, canAnswer: true, isDisabled: true },
])('only the member can answer, in time (impersonated: $isImpersonated, in time: $canAnswer)', async ({ isImpersonated, canAnswer, isDisabled }) => {
    const data = MemberEventAttendance.create({ canAnswer, own: [OwnAttendance.create({ eventId: 'event', memberId: 'lotte', firstName: 'Lotte' })] });
    const attendance = { data, errorBox: null, answer: vi.fn() } as unknown as MemberEventAttendanceManager;
    render(AttendanceAnswerBox, {
        props: { attendance, event: Event.create({}), family: new PlatformFamily({ platform: Platform.create({}) }), canRegister: false },
        global: {
            provide: { $context: { user: UserWithMembers.create({ email: 'els@example.com', impersonatedBy: isImpersonated ? ImpersonatedBy.create({ id: 'admin', email: 'admin@example.com' }) : null }) } },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            directives: { tooltip: {} },
        },
    });
    for (const radio of page.getByRole('radio').all()) {
        await (isDisabled ? expect.element(radio).toBeDisabled() : expect.element(radio).toBeEnabled());
    }
    expect(page.getByRole('radio').all()).toHaveLength(3);
});
