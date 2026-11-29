import { JudicialRecordStatus } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import JudicialRecordsView from './JudicialRecordsView.vue';

function renderView() {
    const show = vi.fn().mockResolvedValue(undefined);

    render(JudicialRecordsView, {
        global: {
            components: { STList, STListItem },
            provide: {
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

    return { show };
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

test('the queue of waiting extracts is a screen of its own, without a filter', async () => {
    const { show } = renderView();

    await userEvent.click(row('queue'));

    expect(show).toHaveBeenCalledTimes(1);
    expect((await shownProperties(show)).customFilter).toBeUndefined();
});

test('missing members are the ones asked for an extract, including those rejected for now', async () => {
    expect(await filterOf('missing')).toEqual({
        judicialRecordStatus: {
            $in: [JudicialRecordStatus.Required, JudicialRecordStatus.TemporarilyRejected],
        },
    });
});
