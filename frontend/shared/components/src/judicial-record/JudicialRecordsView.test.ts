import { SimpleError } from '@stamhoofd/common-errors';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { EncryptionPublicKeys, JudicialRecordReviewDecision, JudicialRecordStatus, Organization } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import JudicialRecordsView from './JudicialRecordsView.vue';

function renderView({ organization = null, waiting = 3, hasSecurityKey = true, isFullAdmin = true }: { organization?: Organization | null; waiting?: number | Error; hasSecurityKey?: boolean; isFullAdmin?: boolean } = {}) {
    const keysRequest = vi.fn().mockImplementation(() => hasSecurityKey
        ? Promise.resolve({ data: EncryptionPublicKeys.create({}) })
        : Promise.reject(new SimpleError({ code: 'no_active_encryption_key', message: 'No key' })));
    const show = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockImplementation(() => waiting instanceof Error ? Promise.reject(waiting) : Promise.resolve({ data: { count: waiting } }));

    render(JudicialRecordsView, {
        global: {
            components: { STList, STListItem },
            provide: {
                $context: { organization, authenticatedServer: { request }, server: { request: keysRequest }, auth: { hasFullAccess: () => isFullAdmin } },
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

test('says that nothing can be uploaded yet while there is no security key', async () => {
    renderView({ hasSecurityKey: false });
    await expect.poll(() => document.querySelector('[data-testid="judicial-record-add-security-key"]')).not.toBeNull();
});

test('leads a full administrator to the security keys, and nobody else', () => {
    renderView();
    expect(document.querySelector('[data-testid="judicial-record-security-key-notice"]')).toBeNull();
    expect(document.querySelector('[data-testid="open-security-keys"]')).not.toBeNull();

    document.body.innerHTML = '';
    renderView({ isFullAdmin: false });
    expect(document.querySelector('[data-testid="open-security-keys"]')).toBeNull();
});

test('inside an organization of a platform, the keys of the platform count and cannot be added', async () => {
    TestUtils.setEnvironment('userMode', 'platform');
    const request = vi.fn().mockRejectedValue(new SimpleError({ code: 'no_active_encryption_key', message: 'No key' }));
    const serverForOrganization = vi.spyOn(SessionContext, 'serverForOrganization').mockReturnValue({ request } as any);

    // The organization has a key of its own, which nothing is encrypted for
    renderView({ organization: Organization.create({ name: 'Testgroep' }), hasSecurityKey: true });

    await expect.poll(() => document.querySelector('[data-testid="judicial-record-security-key-notice"]')).not.toBeNull();
    expect(serverForOrganization).toHaveBeenCalledWith(null);
    expect(document.querySelector('[data-testid="judicial-record-add-security-key"]')).toBeNull();
    expect(document.querySelector('[data-testid="open-security-keys"]')).toBeNull();
});
