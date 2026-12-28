import type { TestSecurityKey } from '@stamhoofd/frontend-security-keys/tests/securityKeys.ts';
import { answerAsSecurityKey, createTestSecurityKey, createTestSession, encryptTestItem } from '@stamhoofd/frontend-security-keys/tests/securityKeys.ts';
import { lockSecurityKey } from '@stamhoofd/frontend-security-keys/unlockedSecurityKeys.ts';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { JudicialRecordCheck, JudicialRecordCheckReport, JudicialRecordCheckResult, JudicialRecordCheckStatus, JudicialRecordReviewDetails, JudicialRecordReviewAction, JudicialRecordReviewDecision, JudicialRecordReviewView as JudicialRecordReviewViewStruct, MemberDetails, MemberJudicialRecord, MemberWithRegistrationsBlob, MembersBlob, Organization, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { SimpleError } from '@stamhoofd/common-errors';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CenteredMessage } from '../overlays/CenteredMessage';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import { memberViewLoadersKey } from '../members/memberViewLoaders';
import { JudicialRecordReviewSession } from './JudicialRecordReviewSession';
import JudicialRecordReviewView from './JudicialRecordReviewView.vue';

const authenticate = vi.hoisted(() => vi.fn());
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn(), startAuthentication: authenticate }));
vi.mock('@stamhoofd/frontend-application/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: () => null }));

/**
 * The checks themselves are covered by @stamhoofd/judicial-record-check, which builds its own signed pdfs for
 * it. Every one of the five leans on a real document from FOD Justitie, so what this suite supplies is a
 * verdict rather than a fixture.
 */
vi.mock('@stamhoofd/judicial-record-check', () => ({
    checkJudicialRecord: vi.fn(),
}));

const { checkJudicialRecord } = await import('@stamhoofd/judicial-record-check');
const check = vi.mocked(checkJudicialRecord);

/** Drawing the pdf is pdfjs's business and has nothing to do with what this view decides. */
vi.mock('@stamhoofd/frontend-pdf-viewer/PdfViewer.vue', () => ({
    default: {
        name: 'PdfViewer',
        props: ['data', 'horizontal', 'fixedHeight'],
        emits: ['error', 'loaded', 'page'],
        template: '<div data-testid="pdf-viewer" @break="$emit(\'error\', $event.detail)" />',
        methods: { goToPage: () => undefined },
        mounted(this: { $emit: (event: string, ...args: unknown[]) => void }) {
            this.$emit('loaded', { pageCount: 1 });
        },
    },
}));

const DELIVERED_AT = new Date(2026, 0, 15, 10, 30);

const MemberView = { name: 'MemberView', template: '<div />' };
const memberViewLoaders = {
    details: () => Promise.resolve({ default: MemberView }),
    member: () => Promise.resolve({ default: MemberView }),
    messages: () => Promise.resolve({ default: MemberView }),
};
const DOCUMENT = new Uint8Array([1, 2, 3, 4]);

function createReport(statuses: Partial<Record<JudicialRecordCheck, JudicialRecordCheckStatus>>): JudicialRecordCheckReport {
    return JudicialRecordCheckReport.create({
        checks: Object.entries(statuses).map(([check, status]) => JudicialRecordCheckResult.create({
            check: check as JudicialRecordCheck,
            status,
            reason: 'Een reden.',
        })),
    });
}

/** Everything about the document is in order, there is simply something on the record. */
const notEmptyReport = () => createReport({
    [JudicialRecordCheck.Authentic]: JudicialRecordCheckStatus.Passed,
    [JudicialRecordCheck.Model]: JudicialRecordCheckStatus.Passed,
    [JudicialRecordCheck.Identity]: JudicialRecordCheckStatus.Passed,
    [JudicialRecordCheck.Age]: JudicialRecordCheckStatus.Passed,
    [JudicialRecordCheck.EmptyRecord]: JudicialRecordCheckStatus.Failed,
});

beforeEach(() => {
    check.mockReset();
    authenticate.mockReset();
    check.mockResolvedValue({ report: notEmptyReport(), certificatePath: null, extract: null } as never);
});

afterEach(() => {
    vi.restoreAllMocks();
});

function createMember({ identityMatches = true, hasDocument = true }: { identityMatches?: boolean; hasDocument?: boolean } = {}) {
    const platform = Platform.create({});
    const organization = Organization.create({ name: 'KSA Sint-Jan' });
    const family = new PlatformFamily({ platform, contextOrganization: organization });

    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({
            organizationId: organization.id,
            details: MemberDetails.create({
                firstName: 'Simon',
                lastName: 'Backx',
                birthDay: new Date(Date.UTC(1990, 3, 5)),
            }),
            judicialRecord: MemberJudicialRecord.create({
                reviewDecision: JudicialRecordReviewDecision.UnderReview,
                identityMatches,
                reviewedAt: null,
                hasDocument,
            }),
        }),
    });
    family.add(member);

    return reactive(member) as unknown as PlatformMember;
}

/**
 * One request handler for the calls the view makes, told apart by path: what was decided before, the bytes,
 * the decision going back, and how many extracts still wait after it.
 */
function createRequest({ reviewView, document = DOCUMENT }: { reviewView: JudicialRecordReviewViewStruct | Error; document?: Uint8Array | Error }) {
    return vi.fn().mockImplementation(({ path, method }: { path: string; method: string }) => {
        if (path.endsWith('/judicial-record/review') && method === 'GET') {
            return reviewView instanceof Error
                ? Promise.reject(reviewView)
                : Promise.resolve({ data: reviewView });
        }

        if (path.endsWith('/judicial-record/document')) {
            return document instanceof Error
                ? Promise.reject(document)
                : Promise.resolve({ data: document.buffer });
        }

        if (path.endsWith('/judicial-record/review') && method === 'POST') {
            return Promise.resolve({ data: MembersBlob.create({ members: [], organizations: [] }) });
        }

        if (path === '/judicial-records/count') {
            return Promise.resolve({ data: { count: 1 } });
        }

        throw new Error('Unexpected request ' + method + ' ' + path);
    });
}

const RECORD_ID = '5d2f7c1a-3b8e-4f60-9a17-c4e0d9b86f35';

function waiting(options: Partial<{ recordId: string; reviewDecision: JudicialRecordReviewDecision; comment: string | null; hasDocument: boolean; reviewedAt: Date | null }> = {}) {
    return JudicialRecordReviewViewStruct.create({
        recordId: options.recordId ?? RECORD_ID,
        reviewDecision: options.reviewDecision ?? JudicialRecordReviewDecision.UnderReview,
        reviewDetails: options.comment === undefined
            ? null
            : JudicialRecordReviewDetails.create({ name: 'Benjamin', email: 'benjamin@example.com', comment: options.comment }),
        reviewedAt: options.reviewedAt ?? null,
        hasDocument: options.hasDocument ?? true,
        deliveredAt: DELIVERED_AT,
    });
}

function renderView({ member = createMember(), reviewView = waiting(), document = DOCUMENT, context, width = 600, ...props }: {
    member?: PlatformMember;
    reviewView?: JudicialRecordReviewViewStruct | Error;
    document?: Uint8Array | Error;
    /** With its own requests, for the parts that need a real session. */
    context?: SessionContext;
    width?: number;
    getPrevious?: ((current: PlatformMember) => PlatformMember | null) | null;
    getNext?: ((current: PlatformMember) => PlatformMember | null) | null;
    savedHandler?: ((navigate: unknown) => Promise<void>) | null;
    session?: JudicialRecordReviewSession;
} = {}) {
    const request = createRequest({ reviewView, document });
    const pop = vi.fn().mockResolvedValue(undefined);
    const present = vi.fn().mockResolvedValue(undefined);
    const show = vi.fn().mockResolvedValue(undefined);

    const view = render(JudicialRecordReviewView, {
        props: { member, ...props },
        attrs: { style: `width: ${width}px;` },
        global: {
            provide: {
                $context: context ?? { authenticatedServer: { request } },
                reactive_navigation_pop: pop,
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: present,
                reactive_navigation_show: show,
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
                [memberViewLoadersKey]: memberViewLoaders,
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                    $isMobile: false,
                    $isPhone: false,
                } as any,
            },
            directives: {
                autofocus: {},
                tooltip: {},
            },
        },
    });

    return { view, request, pop, present, show };
}

function byTestId(testId: string) {
    return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

function outcomeButton(outcome: JudicialRecordReviewAction) {
    return byTestId('judicial-record-outcome-' + outcome);
}

/** The decision rows appear once there is something to decide about. */
async function waitForDecision() {
    await expect.poll(() => outcomeButton(JudicialRecordReviewDecision.Ok)).not.toBeNull();
}

function pick(outcome: JudicialRecordReviewAction) {
    outcomeButton(outcome)!.click();
}

/** The properties the comment sheet was opened with, through the async wrapper it is loaded by. */
async function openedSheet(present: ReturnType<typeof vi.fn>) {
    await expect.poll(() => present.mock.calls.length).toBeGreaterThan(0);

    const shown = present.mock.calls[0][0].components[0];
    const inner = await shown.properties.promise();

    return inner.properties as { defaultValue: string; placeholder: string; action: ViewAction; saveHandler: (value: string) => Promise<void> };
}

/** The menu shows how many extracts wait, and only this view knows that one was decided. */
function asksWaitingCount(request: ReturnType<typeof vi.fn>) {
    return request.mock.calls.some(([options]) => options.path === '/judicial-records/count');
}

function postedBody(request: ReturnType<typeof vi.fn>) {
    return request.mock.calls.find(([options]) => options.method === 'POST')?.[0].body;
}

test('judges the age of the document on the day it was delivered, and on today against the review limit', async () => {
    const { view } = renderView();

    await waitForDecision();

    // An extract that waited a fortnight for a reviewer was not out of date when the member handed it in
    expect(check.mock.calls[0][0].maxAgeInDays).toBe(31);
    expect(check.mock.calls[0][0].review).toEqual({ deliveredAt: DELIVERED_AT, maxAgeInDays: 90 });
});

test('offers the outcomes a reviewer can give, and nothing else', async () => {
    renderView();
    await waitForDecision();

    for (const outcome of [JudicialRecordReviewDecision.Ok, JudicialRecordReviewDecision.TemporarilyRejected, JudicialRecordReviewAction.NotAdmitted]) {
        expect(outcomeButton(outcome), outcome).not.toBeNull();
    }

    expect(outcomeButton(JudicialRecordReviewDecision.UnderReview)).toBeNull();
});

test.each([
    JudicialRecordReviewDecision.TemporarilyRejected,
])('asks for the comment %s rests on, and records it trimmed', async (outcome) => {
    const { request, present, pop } = renderView();
    await waitForDecision();

    pick(outcome);

    const sheet = await openedSheet(present);
    // Rejecting takes the approval away from a member, so its button warns
    expect(sheet.action.type).toBe('destructive');
    await sheet.saveHandler('  Onleesbaar.  ');

    await expect.poll(() => postedBody(request)).toEqual({ reviewDecision: outcome, comment: 'Onleesbaar.', recordId: RECORD_ID });
    await expect.poll(() => pop).toHaveBeenCalled();
});

test.each([
    JudicialRecordReviewDecision.TemporarilyRejected,
])('refuses %s with an empty comment, without asking the backend', async (outcome) => {
    const { request, present } = renderView();
    await waitForDecision();

    pick(outcome);

    const sheet = await openedSheet(present);
    await expect(sheet.saveHandler('   ')).rejects.toThrow();

    expect(postedBody(request)).toBeUndefined();
});

test.each([
    JudicialRecordReviewDecision.Ok,
])('confirms %s and records it without a comment', async (outcome) => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);

    try {
        const { request, present, pop } = renderView();
        await waitForDecision();

        pick(outcome);

        await expect.poll(() => postedBody(request)).toEqual({ reviewDecision: outcome, comment: null, recordId: RECORD_ID });
        await expect.poll(() => asksWaitingCount(request)).toBe(true);

        // No sheet: an approval carries nothing for the member to read
        expect(present).not.toHaveBeenCalled();
        expect(confirm).toHaveBeenCalled();
        await expect.poll(() => pop).toHaveBeenCalled();
    } finally {
        confirm.mockRestore();
    }
});

test('records nothing when the confirmation is declined', async () => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);

    try {
        const { request } = renderView();
        await waitForDecision();

        pick(JudicialRecordReviewDecision.Ok);

        await expect.poll(() => confirm).toHaveBeenCalled();
        expect(postedBody(request)).toBeUndefined();
    } finally {
        confirm.mockRestore();
    }
});

test('hands over to the caller instead of leaving, so a list can open the next member', async () => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const savedHandler = vi.fn().mockResolvedValue(undefined);

    try {
        const { pop } = renderView({ savedHandler });
        await waitForDecision();

        pick(JudicialRecordReviewDecision.Ok);

        await expect.poll(() => savedHandler).toHaveBeenCalled();
        expect(pop).not.toHaveBeenCalled();
    } finally {
        confirm.mockRestore();
    }
});

test('opens the next extract of the list once this one is decided', async () => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const other = createMember();

    try {
        const { request, pop, show } = renderView({ getPrevious: () => null, getNext: () => other });
        await waitForDecision();

        pick(JudicialRecordReviewDecision.Ok);

        await expect.poll(() => show).toHaveBeenCalled();
        expect(postedBody(request)).toEqual({ reviewDecision: JudicialRecordReviewDecision.Ok, comment: null, recordId: RECORD_ID });
        expect(show.mock.calls[0][0].components[0].properties.member).toBe(other);
        expect(pop).not.toHaveBeenCalled();
    } finally {
        confirm.mockRestore();
    }
});

test('shows who decided what and when for an extract that was reviewed before, with nothing left to decide', async () => {
    const { view, request } = renderView({
        reviewView: waiting({
            reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected,
            comment: 'Onleesbaar.',
            reviewedAt: new Date(2026, 0, 20, 9, 0),
            hasDocument: false,
        }),
    });

    const decision = view.getByTestId('judicial-record-decision');

    await expect.element(decision).toHaveTextContent('Nieuw uittreksel nodig');
    await expect.element(decision).toHaveTextContent('Onleesbaar.');
    await expect.element(decision).toHaveTextContent('door Benjamin');
    await expect.element(decision).toHaveTextContent('20 januari 2026');

    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).toBeNull();
    expect(check).not.toHaveBeenCalled();
    expect(request.mock.calls.some(([options]) => options.path.endsWith('/judicial-record/document'))).toBe(false);
});

test('offers the arrows only when a list says what comes before and after', async () => {
    renderView();
    await waitForDecision();

    expect(byTestId('judicial-record-next')).toBeNull();
    expect(byTestId('judicial-record-previous')).toBeNull();
});

test('offers the arrows when opened from a list', async () => {
    const other = createMember();

    renderView({ getPrevious: () => null, getNext: () => other });
    await waitForDecision();

    expect(byTestId('judicial-record-next')).not.toBeNull();
    expect((byTestId('judicial-record-next') as HTMLButtonElement).disabled).toBe(false);
    expect((byTestId('judicial-record-previous') as HTMLButtonElement).disabled).toBe(true);
});

test('says so when the document is gone, and offers nothing to decide', async () => {
    const { view } = renderView({ reviewView: waiting({ hasDocument: false }) });

    await expect.element(view.getByText('niet meer beschikbaar', { exact: false })).toBeVisible();

    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).toBeNull();
    expect(check).not.toHaveBeenCalled();
});

/** An extract delivered under a former name is no extract of the member as they are now, so it was never delivered. */
test('shows a renamed member as having delivered nothing, without mentioning the old extract', async () => {
    const { view } = renderView({
        member: createMember({ identityMatches: false }),
        reviewView: new SimpleError({ code: 'judicial_record_not_found', message: 'Er is geen uittreksel om te beoordelen.', statusCode: 404 }),
    });

    await expect.element(view.getByText('Er is geen uittreksel om te beoordelen.', { exact: false })).toBeVisible();

    expect(view.container.textContent).not.toContain('gewijzigd');
    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).toBeNull();
});

test('offers nothing to decide when the document could not be fetched', async () => {
    const { view } = renderView({
        document: new SimpleError({ code: 'judicial_record_document_not_available', message: 'Niet beschikbaar.' }),
    });

    await expect.element(view.getByText('Niet beschikbaar.', { exact: false })).toBeVisible();

    // A decision deletes the extract, so a reviewer who never saw it may not take one
    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).toBeNull();
});

test('offers nothing to decide when the review itself could not be fetched', async () => {
    const { view } = renderView({
        reviewView: new SimpleError({ code: 'not_available', message: 'De beoordeling is niet beschikbaar.' }),
    });

    await expect.element(view.getByText('De beoordeling is niet beschikbaar.', { exact: false })).toBeVisible();

    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).toBeNull();
});

test('still lets the reviewer decide when the automatic check crashed, which is not a failed load', async () => {
    check.mockRejectedValue(new Error('pdfjs gave up'));

    const { view } = renderView();

    await expect.element(view.getByText('automatische controle niet uitvoeren', { exact: false })).toBeVisible();

    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).not.toBeNull();
    expect(document.body.textContent).not.toContain('We controleren het uittreksel');
});

test('offers the document as a download when the viewer cannot draw it', async () => {
    const downloadFile = vi.spyOn(AppManager.shared, 'downloadFile').mockResolvedValue(undefined);
    renderView();
    await expect.poll(() => byTestId('pdf-viewer')).not.toBeNull();
    expect(byTestId('judicial-record-download')).toBeNull();

    byTestId('pdf-viewer')!.dispatchEvent(new CustomEvent('break', { detail: new Error('Cannot draw') }));

    await expect.poll(() => byTestId('judicial-record-download')).not.toBeNull();
    byTestId('judicial-record-download')!.click();
    await expect.poll(() => downloadFile).toHaveBeenCalled();
    const file = downloadFile.mock.calls[0][0] as File;
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(DOCUMENT);
});

test('offers nothing to decide while the document is still loading', async () => {
    const { request } = renderView();
    const implementation = request.getMockImplementation()!;
    let finish = () => undefined as void;
    request.mockImplementation((options: { path: string; method: string }) => options.path.endsWith('/document')
        ? new Promise((resolve) => {
                finish = () => resolve(implementation(options));
            })
        : implementation(options));

    await expect.poll(() => request.mock.calls.some(([options]) => options.path.endsWith('/document'))).toBe(true);
    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).toBeNull();

    finish();
    await waitForDecision();
});

test('shows what another reviewer decided in the meantime', async () => {
    vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const onFinished = vi.fn();
    const { view, request } = renderView({ session: new JudicialRecordReviewSession(onFinished) });
    await waitForDecision();

    const decided = createRequest({ reviewView: waiting({ reviewDecision: JudicialRecordReviewDecision.Ok, comment: null, reviewedAt: new Date() }) });
    request.mockImplementation((options: { path: string; method: string }) => options.method === 'POST'
        ? Promise.reject(new SimpleError({ code: 'judicial_record_already_reviewed', message: 'Already reviewed' }))
        : decided(options));
    pick(JudicialRecordReviewDecision.Ok);

    await expect.poll(() => byTestId('judicial-record-decision')).not.toBeNull();
    expect(byTestId('judicial-record-decision')!.textContent).toContain('Benjamin');
    expect(byTestId('pdf-viewer')).toBeNull();
    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).toBeNull();
    expect(asksWaitingCount(request)).toBe(true);

    await view.unmount();
    await expect.poll(() => onFinished).toHaveBeenCalledTimes(1);
});

test('a comment that was typed for an extract is not used for the one that replaced it', async () => {
    const { request, present } = renderView();
    await waitForDecision();
    pick(JudicialRecordReviewDecision.TemporarilyRejected);
    const sheet = await openedSheet(present);

    // A colleague rejected it as well, and the member already delivered another one
    const replaced = createRequest({ reviewView: waiting({ recordId: crypto.randomUUID() }) });
    request.mockImplementation((options: { path: string; method: string }) => options.method === 'POST'
        ? Promise.reject(new SimpleError({ code: 'judicial_record_already_reviewed', message: 'Already reviewed' }))
        : replaced(options));
    await expect(sheet.saveHandler('Onleesbaar.')).rejects.toThrow();
    await waitForDecision();
    await expect(sheet.saveHandler('Onleesbaar.')).rejects.toThrow();

    const sent = request.mock.calls.filter(([options]) => options.method === 'POST').map(([options]) => options.body.recordId);
    expect(sent).toEqual([RECORD_ID, RECORD_ID]);
});

/** An extract encrypted for `keys`, in a session where the authenticator holds `touched`. */
async function renderEncrypted({ encryptedFor, touched, width }: { encryptedFor?: TestSecurityKey; touched?: TestSecurityKey; width?: number } = {}) {
    const session = createTestSession();
    const organizationId = session.context.organization!.id;
    const key = encryptedFor ?? await createTestSecurityKey({ organizationId });
    const touchedKey = touched ?? key;
    const { item, ciphertext } = await encryptTestItem({ organizationId, keys: [key], data: DOCUMENT });

    const reviewView = waiting();
    reviewView.encryption = item;
    const reviewRequest = createRequest({ reviewView, document: ciphertext });
    session.authenticatedServer.request.mockImplementation((options: { path: string; method: string }) => {
        if (options.path === '/encryption-keys/unlock-data') {
            return Promise.resolve({ data: [touchedKey.unlockData] });
        }
        return reviewRequest(options);
    });
    authenticate.mockImplementation(answerAsSecurityKey(touchedKey).answer);

    return { ...renderView({ context: session.context, width }), context: session.context };
}

test('asks for a security key before it shows an encrypted extract, and offers nothing to decide until then', async () => {
    const { view } = await renderEncrypted();

    const unlock = view.getByTestId('security-key-unlock');
    await expect.element(unlock).toBeVisible();
    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).toBeNull();
    expect(check).not.toHaveBeenCalled();

    await unlock.click();
    await waitForDecision();

    await expect.poll(() => check).toHaveBeenCalledOnce();
    expect(new Uint8Array(check.mock.calls[0][0].data as Uint8Array)).toEqual(DOCUMENT);
    expect(byTestId('security-key-unlock')).toBeNull();
});

test('takes the extract off the screen when the key is locked', async () => {
    // Wide enough for a column of its own, which is not part of what the prompt for the key replaces
    const { view, context } = await renderEncrypted({ width: 2400 });
    await view.getByTestId('security-key-unlock').click();
    await waitForDecision();
    await expect.poll(() => byTestId('pdf-viewer')).not.toBeNull();

    lockSecurityKey(context);

    await expect.element(view.getByTestId('security-key-unlock')).toBeVisible();
    expect(byTestId('pdf-viewer')).toBeNull();
    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).toBeNull();
});

test('keeps telling that a colleague was faster once the extract that was delivered since is decrypted', async () => {
    vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const { view, context } = await renderEncrypted();
    await view.getByTestId('security-key-unlock').click();
    await waitForDecision();
    await expect.poll(() => check).toHaveBeenCalledOnce();

    const request = vi.mocked(context.authenticatedServer.request);
    const answer = request.getMockImplementation()!;
    request.mockImplementation(options => options.method === 'POST'
        ? Promise.reject(new SimpleError({ code: 'judicial_record_already_reviewed', message: 'Already reviewed', human: 'Iemand anders was sneller' }))
        : answer(options));
    pick(JudicialRecordReviewDecision.Ok);

    // The checks run again on the document that was loaded and decrypted after the refusal
    await expect.poll(() => check).toHaveBeenCalledTimes(2);
    await expect.element(view.getByText('Iemand anders was sneller')).toBeVisible();
});

test('opens the next extract without another touch', async () => {
    const { view, context } = await renderEncrypted();
    await view.getByTestId('security-key-unlock').click();
    await waitForDecision();
    await view.unmount();

    renderView({ context });
    await waitForDecision();

    expect(authenticate).toHaveBeenCalledOnce();
});

test('asks for another key when the one that was touched does not open the extract', async () => {
    const organizationId = crypto.randomUUID();
    const { view } = await renderEncrypted({ touched: await createTestSecurityKey({ organizationId }) });
    await view.getByTestId('security-key-unlock').click();

    await expect.element(view.getByText('Probeer een andere beveiligingssleutel', { exact: false })).toBeVisible();
    await expect.element(view.getByTestId('security-key-unlock')).toBeVisible();
    expect(outcomeButton(JudicialRecordReviewDecision.Ok)).toBeNull();
});

test('explains what not admitting means before anything is removed', async () => {
    const member = createMember();
    const { request, present } = renderView({ member });
    await waitForDecision();

    pick(JudicialRecordReviewAction.NotAdmitted);

    await expect.poll(() => present.mock.calls.length).toBe(1);
    const shown = await present.mock.calls[0][0].components[0].properties.promise();
    expect(shown.properties.member).toBe(member);
    expect(request.mock.calls.some(([options]) => options.method === 'DELETE' || options.method === 'POST')).toBe(false);
});

test('removes the extract once the reviewer confirms, and moves on like a decision does', async () => {
    const { request, present, pop } = renderView();
    await waitForDecision();

    pick(JudicialRecordReviewAction.NotAdmitted);
    await expect.poll(() => present.mock.calls.length).toBe(1);

    const shown = await present.mock.calls[0][0].components[0].properties.promise();
    const properties = shown.properties as { removeHandler: () => Promise<void>; removedHandler: () => Promise<void> };

    await properties.removeHandler();
    expect(request.mock.calls.find(([options]) => options.method === 'POST')?.[0]).toMatchObject({
        path: expect.stringMatching(/\/judicial-record\/review$/),
        body: { reviewDecision: 'NotAdmitted', comment: null, recordId: RECORD_ID },
    });
    expect(pop).not.toHaveBeenCalled();

    await properties.removedHandler();
    expect(pop).toHaveBeenCalled();
});

test('shows who the extract belongs to, and opens the member from there', async () => {
    const member = createMember();
    const { present } = renderView({ member });

    const row = byTestId('judicial-record-member')!;
    expect(row.textContent).toContain('Simon Backx');
    expect(row.textContent).toContain('Geboren op 5 april 1990');

    row.click();

    await expect.poll(() => present.mock.calls.length).toBe(1);
    const root = present.mock.calls[0][0].components[0].properties.root;
    const shown = await root.properties.promise();
    expect(shown.properties.member).toBe(member);
});
