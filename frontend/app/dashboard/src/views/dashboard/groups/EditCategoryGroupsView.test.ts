import { SimpleError } from '@stamhoofd/common-errors';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { GroupCategory, GroupCategorySettings, Organization, OrganizationRegistrationPeriod, Platform, RegistrationPeriod } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import EditCategoryGroupsView from './EditCategoryGroupsView.vue';

afterEach(() => vi.restoreAllMocks());

test('deleting shows a loading state, sends one request and shows the error when it fails', async () => {
    const organization = Organization.create({});
    const context = new SessionContext(organization, Platform.create({}));
    const category = GroupCategory.create({ settings: GroupCategorySettings.create({ name: 'Kampen' }) });
    const period = OrganizationRegistrationPeriod.create({ period: RegistrationPeriod.create({}) });
    period.settings.categories.push(category);
    vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);

    let fail!: () => void;
    const saveHandler = vi.fn().mockReturnValue(new Promise((_, reject) => {
        fail = () => reject(new SimpleError({ code: 'delete_failed', message: 'Verwijderen is mislukt' }));
    }));

    const result = render(EditCategoryGroupsView, {
        props: { organization, category, isNew: false, period, periods: [period], saveHandler },
        global: {
            provide: { $context: context, reactive_navigation_pop: vi.fn(), reactive_navigation_present: vi.fn() },
            directives: { tooltip: {}, autofocus: {} },
            config: { globalProperties: { $t: (key: string) => key } as any },
        },
    });
    const trash = result.container.querySelector<HTMLButtonElement>('button.icon.trash')!;

    trash.click();
    await expect.poll(() => result.container.querySelector('.loading-button.loading')).not.toBeNull();
    trash.click();
    fail();

    await expect.poll(() => result.container.textContent).toContain('Verwijderen is mislukt');
    expect(result.container.querySelector('.loading-button.loading')).toBeNull();
    expect(saveHandler).toHaveBeenCalledOnce();
});
