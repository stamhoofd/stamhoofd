import { expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { JudicialRecordReviewSession } from './JudicialRecordReviewSession';

test('reloads the list once, when the reviewer is back in it', async () => {
    const onFinished = vi.fn();
    const session = new JudicialRecordReviewSession(onFinished);

    session.open();
    session.changed();

    // The next extract
    session.close();
    session.open();
    await nextTick();
    expect(onFinished).not.toHaveBeenCalled();

    session.close();
    await nextTick();
    expect(onFinished).toHaveBeenCalledTimes(1);
});

test('does not reload the list when nothing was decided', async () => {
    const onFinished = vi.fn();
    const session = new JudicialRecordReviewSession(onFinished);

    session.open();
    session.close();
    await nextTick();

    expect(onFinished).not.toHaveBeenCalled();
});
