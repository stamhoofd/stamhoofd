import { SimpleError } from '@stamhoofd/common-errors';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { EmailTemplateType, Organization, Platform } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import SaveView from '../navigation/SaveView.vue';
import EditEmailTemplatesView from './EditEmailTemplatesView.vue';

afterEach(() => vi.restoreAllMocks());

test('a failed load shows the error instead of a spinner', async () => {
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    const request = vi.fn().mockRejectedValue(new SimpleError({ code: 'load_failed', message: 'Laden is mislukt' }));
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue({ request } as any);

    const result = render(EditEmailTemplatesView, {
        props: { types: [EmailTemplateType.SavedMembersEmail] },
        global: {
            provide: { $context: context, reactive_navigation_pop: vi.fn(), reactive_navigation_present: vi.fn() },
            components: { SaveView, STErrorsDefault, STList, STListItem },
            directives: { tooltip: {} },
            config: { globalProperties: { $t: (key: string) => key } as any },
        },
    });

    await expect.poll(() => request.mock.calls.length).toBe(1);
    await expect.poll(() => result.container.textContent).toContain('Laden is mislukt');
});
