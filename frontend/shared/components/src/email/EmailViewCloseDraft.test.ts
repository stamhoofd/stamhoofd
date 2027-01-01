import { Email, EmailPreview, EmailRecipientFilter, EmailRecipientSubfilter, EmailStatus, Event as EventStruct, Organization, Platform, TranslatedString } from '@stamhoofd/structures';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { defineComponent, h, ref } from 'vue';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { CenteredMessage } from '../overlays/CenteredMessage';
import { createInvitationContent } from '../attendance/useAttendanceEmails.ts';
import EmailView from './EmailView.vue';

const EMPTY_DOCUMENT = { type: 'doc', content: [{ type: 'paragraph' }] };

// The server returns the keys of a document in alphabetical order, the editor does not
const TEMPLATE_DOCUMENT = { content: [{ content: [{ text: 'Dag allemaal,', type: 'text' }], type: 'paragraph' }], type: 'doc' };

type ViewInstance = { shouldNavigateAway: () => Promise<boolean> };
type MockedRequest = { method: string; path: string; body?: AutoEncoderPatchType<Email> };

/**
 * Renders the composer with a server that stores one draft: it creates it, returns it and deletes it.
 */
function renderView({ editEmail = null, json = EMPTY_DOCUMENT, subject = '', recipientFilter = EmailRecipientFilter.create({}), changeOnServer, failDelete = false }: { editEmail?: EmailPreview | null; json?: object; subject?: string; recipientFilter?: EmailRecipientFilter; changeOnServer?: (draft: EmailPreview) => void; failDelete?: boolean } = {}) {
    const draft = EmailPreview.create({ status: EmailStatus.Draft, emailRecipientsCount: 12, json, subject, recipientFilter });
    const request = vi.fn((r: MockedRequest) => {
        const data = draft.clone();
        if (r.method === 'GET') {
            changeOnServer?.(data);
        }
        if (r.method === 'PATCH' && r.body?.deletedAt) {
            if (failDelete) {
                return Promise.reject(new SimpleError({ code: 'failed', message: 'Failed' }));
            }
            data.deletedAt = r.body.deletedAt;
        }
        return Promise.resolve({ data });
    });
    const view = ref<ViewInstance | null>(null);

    const Wrapper = defineComponent({
        setup() {
            return () => h(EmailView, {
                ref: view,
                editEmail,
                defaultContent: json,
                recipientFilterOptions: [{
                    type: 'ChooseOne' as const,
                    options: [{ id: 'members', name: 'Alle leden', value: [] }],
                }],
            });
        },
    });

    render(Wrapper, {
        global: {
            components: { STErrorsDefault, STList, STListItem, STNavigationBar },
            provide: {
                $context: {
                    platform: Platform.create({}),
                    organization: Organization.create({ name: 'Voorbeeldvereniging' }),
                    auth: {
                        hasPlatformFullAccess: () => false,
                        hasFullAccess: () => false,
                        hasResourceAccessRight: () => true,
                        canManageEmailTemplates: () => false,
                    },
                    authenticatedServer: { request },
                },
                stamhoofd_app: 'dashboard',
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_show: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $isMobile: false,
                    $isPhone: false,
                    formatInteger: (value: number) => value.toString(),
                } as any,
            },
            directives: {
                autofocus: {},
                tooltip: {},
                color: {},
            },
        },
    });

    const deleteRequests = () => request.mock.calls.filter(([r]) => r.method === 'PATCH' && !!r.body?.deletedAt);
    const saveRequests = () => request.mock.calls.filter(([r]) => r.method === 'PATCH' && !r.body?.deletedAt);

    return { view, request, deleteRequests, saveRequests };
}

afterEach(() => {
    vi.restoreAllMocks();
});

async function subjectInput() {
    await expect.poll(() => document.querySelector('#mail-subject')).not.toBeNull();
    await expect.poll(() => document.querySelector('.ProseMirror')).not.toBeNull();
    return document.querySelector<HTMLInputElement>('#mail-subject')!;
}

function typeSubject(input: HTMLInputElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event('input'));
}

// The editor may not normalize it, because the draft would then look changed
const createInvitation = () => createInvitationContent(
    EventStruct.create({ name: TranslatedString.create('Repetitie'), typeId: '', startDate: new Date('2027-01-12T18:30:00Z'), endDate: new Date('2027-01-12T21:00:00Z') }),
    'https://example.com/activiteit',
    'Demokoor',
);

test.each([
    ['filled from a default template', () => TEMPLATE_DOCUMENT],
    ['without a default template', () => ({})],
    ['filled with an invitation for an event', createInvitation],
])('closing a new message that was never changed deletes its draft (%s)', async (_, createJson) => {
    const { view, deleteRequests } = renderView({ json: createJson() });
    await subjectInput();

    await expect(view.value!.shouldNavigateAway()).resolves.toBe(true);

    expect(deleteRequests()).toHaveLength(1);
});

test('closing a new message that was changed keeps its draft', async () => {
    const { view, deleteRequests, saveRequests } = renderView();
    const input = await subjectInput();

    // Back to how it was opened, so closing does not ask what to do with the changes
    typeSubject(input, 'Uitnodiging');
    typeSubject(input, '');
    await expect.poll(() => saveRequests().length, { timeout: 5_000 }).toBeGreaterThan(0);

    await expect(view.value!.shouldNavigateAway()).resolves.toBe(true);

    expect(deleteRequests()).toHaveLength(0);
});

test('closing a new message with only text in the body keeps its draft', async () => {
    const { view, deleteRequests, saveRequests } = renderView();
    await subjectInput();
    const keepDraft = vi.spyOn(CenteredMessage, 'show').mockResolvedValue('save');

    await userEvent.click(document.querySelector('.ProseMirror')!);
    await userEvent.keyboard('Tot zaterdag');
    await expect.poll(() => saveRequests().length, { timeout: 5_000 }).toBeGreaterThan(0);

    await expect(view.value!.shouldNavigateAway()).resolves.toBe(true);

    expect(keepDraft).toHaveBeenCalledOnce();
    expect(deleteRequests()).toHaveLength(0);
});

test('closing a new message after trying to send it keeps its draft', async () => {
    const { view, request } = renderView();
    const input = await subjectInput();
    const missingSubject = vi.spyOn(Toast, 'error');

    input.closest('form')!.requestSubmit();
    await expect.poll(() => missingSubject.mock.calls.length).toBe(1);

    await expect(view.value!.shouldNavigateAway()).resolves.toBe(true);

    expect(request.mock.calls.map(([r]) => r.method)).toEqual(['POST']);
});

test('closing a new message twice deletes its draft once', async () => {
    const { view, deleteRequests } = renderView();
    await subjectInput();

    await expect(Promise.all([view.value!.shouldNavigateAway(), view.value!.shouldNavigateAway()])).resolves.toEqual([true, false]);
    expect(deleteRequests()).toHaveLength(1);

    // Nothing is left to delete
    await expect(view.value!.shouldNavigateAway()).resolves.toBe(true);
    expect(deleteRequests()).toHaveLength(1);
});

test('closing a new message still closes when deleting its draft fails', async () => {
    const { view, deleteRequests } = renderView({ failDelete: true });
    await subjectInput();

    await expect(view.value!.shouldNavigateAway()).resolves.toBe(true);

    expect(deleteRequests()).toHaveLength(1);
});

test.each([
    ['its subject changed', (draft: EmailPreview) => { draft.subject = 'Uitnodiging'; }],
    ['it is no longer a draft', (draft: EmailPreview) => { draft.status = EmailStatus.Sending; }],
])('closing a new message keeps a draft that was changed elsewhere (%s)', async (_, changeOnServer) => {
    const { view, deleteRequests } = renderView({ changeOnServer });
    await subjectInput();

    await expect(view.value!.shouldNavigateAway()).resolves.toBe(true);

    expect(deleteRequests()).toHaveLength(0);
});

test('closing an existing draft that was reopened keeps it', async () => {
    const editEmail = EmailPreview.create({ status: EmailStatus.Draft, recipientFilter: EmailRecipientFilter.create({}), emailRecipientsCount: 12, json: EMPTY_DOCUMENT });
    const { view, request } = renderView({ editEmail });
    await subjectInput();

    await expect(view.value!.shouldNavigateAway()).resolves.toBe(true);

    expect(request).not.toHaveBeenCalled();
});

test('sending an invitation that nobody changed stores its text, with a link to unsubscribe', async () => {
    const json = createInvitation();
    const { request, saveRequests } = renderView({
        json,
        subject: 'Kom je?',
        recipientFilter: EmailRecipientFilter.create({ filters: [EmailRecipientSubfilter.create({})] }),
    });
    const input = await subjectInput();
    expect(request.mock.calls[0][0].body).toMatchObject({ json });
    input.closest('form')!.requestSubmit();
    await expect.poll(() => saveRequests().length, { timeout: 5_000 }).toBe(1);

    const { html, text } = saveRequests()[0][0].body!;
    expect(html).toContain('{{unsubscribeUrl}}');
    expect(html).toContain('https://example.com/activiteit');
    expect(text).toContain('Kom je naar deze activiteit?');
});
