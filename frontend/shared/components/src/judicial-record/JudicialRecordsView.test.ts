import { JudicialRecordReviewDecision, JudicialRecordStatus } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import PromiseView from '#containers/PromiseView.vue';
import JudicialRecordsView from './JudicialRecordsView.vue';

// Set by the application, routes load their component with it
(window as any).PromiseComponent = PromiseView;

function renderView({ waiting = 3 }: { waiting?: number | Error } = {}) {
    const show = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockImplementation(() => waiting instanceof Error ? Promise.reject(waiting) : Promise.resolve({ data: { count: waiting } }));

    render(JudicialRecordsView, {
        global: {
            components: { STList, STListItem },
            provide: {
                $context: { authenticatedServer: { request } },
                reactive_navigation_show: show,
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                } as any,
            },
            directives: { tooltip: {} },
        },
    });

    return { show, request };
}

function row(key: string) {
    return document.querySelector<HTMLElement>(`[data-testid="judicial-records-${key}"]`)!;
}

/** The properties the shown component is given, through the async wrapper the views are loaded with. */
async function shownProperties(show: ReturnType<typeof vi.fn>) {
    const shown = show.mock.calls[0][0].components[0];
    const inner = await shown.properties.promise();

    return inner.properties;
}

/** What the member table is opened with: the filter is the whole point of that button. */
async function filterOf(key: string) {
    const { show } = renderView();

    await userEvent.click(row(key));

    expect(show).toHaveBeenCalledTimes(1);
    return (await shownProperties(show)).customFilter;
}

test('the extracts to review are a table of their own, opened without a member filter', async () => {
    const { show } = renderView();

    await userEvent.click(row('review'));

    expect(show).toHaveBeenCalledTimes(1);
    expect((await shownProperties(show)).customFilter).toBeUndefined();
});

test('says how many extracts are waiting for a reviewer', async () => {
    const { request } = renderView({ waiting: 3 });

    await expect.poll(() => row('waiting-count')?.textContent).toBe('3');

    expect(request.mock.calls[0][0].path).toBe('/judicial-records/count');
    expect(request.mock.calls[0][0].query.filter).toEqual({ reviewDecision: JudicialRecordReviewDecision.UnderReview });
});

test.each([
    ['nothing is waiting', 0],
    ['the count could not be asked', new Error('offline')],
])('shows no number when %s, and still opens', async (_, waiting) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
        const { show, request } = renderView({ waiting });

        await expect.poll(() => request).toHaveBeenCalled();
        expect(row('waiting-count')).toBeNull();

        await userEvent.click(row('review'));
        expect(show).toHaveBeenCalledTimes(1);
    } finally {
        error.mockRestore();
    }
});

test('missing members are the ones asked for an extract, including those rejected for now', async () => {
    expect(await filterOf('missing')).toEqual({
        judicialRecordStatus: {
            $in: [JudicialRecordStatus.Required, JudicialRecordStatus.TemporarilyRejected],
        },
    });
});
