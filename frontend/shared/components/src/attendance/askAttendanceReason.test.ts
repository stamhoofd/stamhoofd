import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import CenteredMessageView from '#overlays/CenteredMessageView.vue';
import { AttendanceAnswer, OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { h, KeepAlive } from 'vue';
import { askAttendanceReason } from './askAttendanceReason.ts';

function ask(reason: string | null, save = vi.fn().mockResolvedValue(undefined)) {
    const skip = vi.fn().mockResolvedValue(undefined);
    let result!: ReturnType<typeof render>;
    const listener = {};
    const pop = vi.fn().mockResolvedValue(undefined);
    const onClosed = vi.fn();
    CenteredMessage.addListener(listener, (centeredMessage) => {
        result = render(() => h(KeepAlive, () => h(CenteredMessageView, { centeredMessage })), {
            global: { provide: { reactive_navigation_pop: pop }, config: { globalProperties: { $t: (key: string) => $t(key) } as any } },
        });
    });
    onTestFinished(() => CenteredMessage.removeListener(listener));
    askAttendanceReason(OwnAttendance.create({ eventId: 'event', memberId: 'amira', firstName: 'Amira', answer: AttendanceAnswer.Absent, reason, isSelf: true }), { save, skip, onClosed });
    return { save, skip, pop, onClosed, noReason: result.getByRole('button', { name: 'Geen reden' }), field: result.getByRole('textbox', { name: 'Reden' }), confirm: result.getByRole('button', { name: 'Opslaan' }) };
}

test('Enter starts a new line in the reason instead of saving it', async () => {
    const { save, pop, field, confirm } = ask(null);
    await expect.element(field).toHaveFocus();
    await expect.element(confirm).toBeDisabled();

    await userEvent.keyboard('Ziek{Enter}Terug op vrijdag');
    await expect.element(field).toHaveValue('Ziek\nTerug op vrijdag');
    expect(save).not.toHaveBeenCalled();

    await confirm.click();
    expect(save).toHaveBeenCalledExactlyOnceWith('Ziek\nTerug op vrijdag');
    await expect.poll(() => pop.mock.calls.length).toBe(1);
});

test('a saved reason can be removed', async () => {
    const { save, field, confirm } = ask('Ziek');
    await field.fill('');
    await confirm.click();
    expect(save).toHaveBeenCalledExactlyOnceWith('');
});

test('without a reason, the answer can still be sent again', async () => {
    const { save, skip, pop, onClosed, noReason } = ask(null);
    await noReason.click();
    expect(skip).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    await expect.poll(() => pop.mock.calls.length).toBe(1);
    // The next question
    expect(onClosed).toHaveBeenCalledOnce();
});
