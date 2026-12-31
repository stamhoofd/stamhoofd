import { Request } from '@stamhoofd/common-networking';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { AttendanceChange, AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import { computed } from 'vue';
import type { EventAttendances } from './useEventAttendances.ts';

type Results = Map<string, AttendanceResult | null>;

/** Goes away by trying again: no connection, or a server that is restarting. */
function isTemporaryError(error: unknown) {
    if (Request.isNetworkError(error)) {
        return true;
    }
    const errors = isSimpleErrors(error) ? error.errors : isSimpleError(error) ? [error] : [];
    // An error of our own server has no status code
    return errors.length > 0 && errors.every(e => (e.statusCode ?? 0) >= 500 || e.code === 'internal_error' || e.code === 'SHUTDOWN');
}

/**
 * Saves who is present while an administrator taps on people. One request runs at a time and a tap waits for the next
 * one, so the last tap on a person always wins. Without a connection the taps stay visible and are sent again.
 */
export class AttendanceRecorder {
    /** Results that are not saved yet, by member id. */
    private readonly pending: Results = new Map();
    /** What was recorded before someone was marked as present, such as excused, for when that is undone. */
    private readonly previous: Results = new Map();
    /** Members for whom saving failed at least once. */
    private readonly failed = new Set<string>();
    private readonly getSavedResult: (memberId: string) => AttendanceResult | null;
    private saving: Promise<void> | null = null;
    private retryTimer: ReturnType<typeof setTimeout> | null = null;
    /** The first time someone is present, everyone else is recorded too: also who was added since the last time. */
    private hasRecordedEveryone = false;

    constructor(
        private readonly attendances: EventAttendances,
        /** An error that does not go away by trying again, such as missing permissions. */
        private readonly onError: (error: unknown) => void,
        private readonly retryDelay = 3000,
    ) {
        // A tap reads the result of everyone, so searching each of them in the list is slow for a large group
        const results = computed(() => new Map(attendances.attendances.map(a => [a.id, a.result])));
        this.getSavedResult = memberId => results.value.get(memberId) ?? null;
    }

    private getResult(memberId: string) {
        const pending = this.pending.get(memberId);
        return pending !== undefined ? pending : this.getSavedResult(memberId);
    }

    isPresent(memberId: string) {
        return this.getResult(memberId) === AttendanceResult.Present;
    }

    hasFailed(memberId: string) {
        return this.failed.has(memberId);
    }

    get hasUnsavedChanges() {
        return this.pending.size > 0;
    }

    set(memberIds: string[], isPresent: boolean) {
        for (const id of memberIds) {
            if (isPresent) {
                if (!this.isPresent(id)) {
                    this.previous.set(id, this.getResult(id));
                }
                this.pending.set(id, AttendanceResult.Present);
            } else {
                // Without a result, the server uses the answer of before the event: excused or absent
                this.pending.set(id, this.previous.get(id) ?? null);
            }
        }
        void this.save();
    }

    /** Another change than a tap: taps wait for it, so an older response never replaces a newer one. Throws when it can't be saved. */
    async change(change: AttendanceChange): Promise<void> {
        const id = change.memberId;
        await this.save();
        while (this.saving) {
            await this.saving;
        }

        // Without a connection a tap can still wait here
        const unsaved = change.result === undefined ? undefined : this.pending.get(id);
        if (unsaved !== undefined) {
            this.pending.delete(id);
        }
        const request = this.attendances.change([change]).then(() => {
            this.failed.delete(id);
            if (change.answer !== undefined) {
                // The answer decides what someone becomes who is not present after all
                this.previous.delete(id);
            }
        }, (error) => {
            if (unsaved !== undefined && !this.pending.has(id)) {
                this.pending.set(id, unsaved);
            }
            throw error;
        });
        this.saving = request.catch(() => {}).then(async () => await this.savePending()).finally(() => {
            this.saving = null;
        });
        await request;
    }

    /** Resolves once everything is saved, or when it can't be saved now. */
    async save(): Promise<void> {
        this.saving ??= this.savePending().finally(() => {
            this.saving = null;
        });
        await this.saving;
    }

    private async savePending() {
        this.clearRetry();
        while (this.pending.size) {
            const sent: Results = new Map(this.pending);
            try {
                await this.send(sent);
            } catch (error) {
                if (isTemporaryError(error)) {
                    for (const id of sent.keys()) {
                        if (this.pending.has(id)) {
                            this.failed.add(id);
                        }
                    }
                    this.retryTimer = setTimeout(() => void this.save(), this.retryDelay);
                    return;
                }
                this.onError(error);
            }
        }
    }

    /** Throws after everything that can be saved is saved. */
    private async send(results: Results) {
        try {
            const recordEveryone = !this.hasRecordedEveryone && [...results.values()].includes(AttendanceResult.Present);
            await this.attendances.change([...results].map(([memberId, result]) => AttendanceChange.create({ memberId, result })), { recordEveryone });
            this.hasRecordedEveryone ||= recordEveryone;
            this.forget(results);
        } catch (error) {
            if (isTemporaryError(error)) {
                throw error;
            }
            if (results.size === 1) {
                this.forget(results);
                throw error;
            }

            // The server refuses all of them because of one person, who left the group for example
            let firstError: Error | null = null;
            for (const result of results) {
                try {
                    await this.send(new Map([result]));
                } catch (error) {
                    if (isTemporaryError(error)) {
                        if (firstError) {
                            // The others are sent again later, but not who was refused
                            this.onError(firstError);
                        }
                        throw error;
                    }
                    firstError ??= error as Error;
                }
            }
            if (firstError) {
                throw firstError;
            }
        }
    }

    /** Keeps a person who was tapped again in the meantime. */
    private forget(sent: Results) {
        for (const [id, result] of sent) {
            this.failed.delete(id);
            if (this.pending.get(id) === result) {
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
