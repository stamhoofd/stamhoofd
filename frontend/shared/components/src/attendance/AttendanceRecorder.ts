import { Request } from '@stamhoofd/common-networking';
import { AttendanceChange, AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import type { EventAttendances } from './useEventAttendances.ts';

/**
 * Saves who is present while an administrator taps on people. One request runs at a time and a tap waits for the next
 * one, so the last tap on a person always wins. Without a connection the taps stay visible and are sent again.
 */
export class AttendanceRecorder {
    /** Taps that are not saved yet, by member id. */
    private readonly pending = new Map<string, boolean>();
    /** Members for whom saving failed at least once. */
    private readonly failed = new Set<string>();
    private isSaving = false;
    private retryTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(
        private readonly attendances: EventAttendances,
        /** An error that does not go away by trying again, such as missing permissions. */
        private readonly onError: (error: unknown) => void,
        private readonly retryDelay = 3000,
    ) {}

    isPresent(memberId: string) {
        return this.pending.get(memberId) ?? this.attendances.attendances.some(a => a.id === memberId && a.result === AttendanceResult.Present);
    }

    hasFailed(memberId: string) {
        return this.failed.has(memberId);
    }

    get hasUnsavedChanges() {
        return this.pending.size > 0;
    }

    set(memberIds: string[], isPresent: boolean) {
        for (const id of memberIds) {
            this.pending.set(id, isPresent);
        }
        void this.save();
    }

    /** Resolves once everything is saved, or when it can't be saved now. */
    async save(): Promise<void> {
        if (this.isSaving || !this.pending.size) {
            return;
        }
        this.clearRetry();
        this.isSaving = true;
        const sent = new Map(this.pending);
        let retry = false;

        try {
            await this.attendances.change([...sent].map(([memberId, isPresent]) => AttendanceChange.create({
                memberId,
                // Without a result, the answer of before the event tells whether someone is excused
                result: isPresent ? AttendanceResult.Present : null,
            })));
            this.forget(sent);
        } catch (error) {
            if (Request.isNetworkError(error)) {
                retry = true;
                for (const id of sent.keys()) {
                    this.failed.add(id);
                }
            } else {
                this.forget(sent);
                this.onError(error);
            }
        } finally {
            this.isSaving = false;
        }

        if (retry) {
            this.retryTimer = setTimeout(() => void this.save(), this.retryDelay);
            return;
        }
        await this.save();
    }

    /** Keeps a person who was tapped again in the meantime. */
    private forget(sent: Map<string, boolean>) {
        for (const [id, isPresent] of sent) {
            this.failed.delete(id);
            if (this.pending.get(id) === isPresent) {
                this.pending.delete(id);
            }
        }
    }

    private clearRetry() {
        if (this.retryTimer) {
            clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }
    }

    destroy() {
        this.clearRetry();
        this.pending.clear();
    }
}
