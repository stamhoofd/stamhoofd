import { AttendanceAnswer, AttendanceResult, EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { SimpleError } from '@stamhoofd/common-errors';
import { expect, test, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { render } from 'vitest-browser-vue';
import EditAttendanceView from './EditAttendanceView.vue';

function renderView(isTaken: boolean) {
    const change = vi.fn().mockResolvedValue(undefined);
    const onSaved = vi.fn();
    const props = {
        attendances: { isTaken, change } as any,
        attendance: EventAttendance.create({ id: 'bram', firstName: 'Bram', answer: AttendanceAnswer.Maybe, result: isTaken ? AttendanceResult.Absent : null }),
        allowMaybe: true,
        onSaved,
    };
    const view = ref<{ shouldNavigateAway: () => Promise<boolean> } | null>(null);
    const screen = render(defineComponent({ setup: () => () => h(EditAttendanceView, { ref: view, ...props }) }), {
        global: {
            provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) },
            config: { globalProperties: { $t: (key: string) => $t(key) } as any },
        },
    });
    const save = async () => {
        await screen.getByTestId('save-attendance').click();
        await expect.poll(() => change.mock.calls.length).toBe(1);
        const [{ memberId, answer, result, reason }] = change.mock.calls[0][0];
        expect(memberId).toBe('bram');
        return { answer, result, reason };
    };
    return { screen, save, change, onSaved, close: () => view.value!.shouldNavigateAway() };
}

test.each([true, false])('only a reason does not overwrite what someone else recorded in the meantime (recorded: %s)', async (isTaken) => {
    const { screen, save } = renderView(isTaken);
    await screen.getByRole('textbox').fill('Ziek');
    expect(await save()).toEqual({ answer: undefined, result: undefined, reason: 'Ziek' });
});

test('stays open while saving, and loads the table again when the response got lost', async () => {
    const { screen, change, onSaved, close } = renderView(true);
    let fail = (_: unknown) => {};
    change.mockReturnValueOnce(new Promise((_, reject) => fail = reject));
    await screen.getByRole('radio', { name: 'Verontschuldigd' }).click({ force: true });
    await screen.getByTestId('save-attendance').click();
    await expect.poll(() => change.mock.calls.length).toBe(1);
    expect(await close()).toBe(false);

    fail(new SimpleError({ code: 'network_timeout', message: 'Timeout' }));
    await expect.poll(() => onSaved.mock.calls.length).toBe(1);
});

test('who is excused afterwards is no longer expected', async () => {
    const { screen, save } = renderView(true);
    await screen.getByRole('radio', { name: 'Verontschuldigd' }).click({ force: true });
    expect(await save()).toEqual({ answer: AttendanceAnswer.Absent, result: AttendanceResult.Excused, reason: undefined });
});
