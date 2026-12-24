import { MemberResponsibility, Organization, OrganizationAdmins, OrganizationRegistrationPeriod, PermissionRoleForResponsibility, Platform, PlatformConfig, RegistrationPeriod, SetupSteps, SetupStepType } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Formatter } from '@stamhoofd/utility';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import Checkbox from '#inputs/Checkbox.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import LoadingButton from '#navigation/LoadingButton.vue';
import SaveView from '#navigation/SaveView.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import STToolbar from '#navigation/STToolbar.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import EditResponsibilitiesView from './EditResponsibilitiesView.vue';

// The view presents the editor of a role lazily: keep its properties, so a test can save a role without opening it
vi.mock('#containers/AsyncComponent.ts', async importOriginal => ({
    ...await importOriginal<typeof import('#containers/AsyncComponent.ts')>(),
    AsyncComponent: (_loader: unknown, properties: unknown) => ({ properties }),
}));

function renderView({ isReview = true, patchFails = false, failingReviews = 0, adminsRequest = Promise.resolve() }: { isReview?: boolean; patchFails?: boolean; failingReviews?: number; adminsRequest?: Promise<void> } = {}) {
    const setupSteps = SetupSteps.create({});
    setupSteps.update(SetupStepType.ResponsibilityPermissions, { finishedSteps: 0, totalSteps: 0 });

    const period = OrganizationRegistrationPeriod.create({ period: RegistrationPeriod.create({}), setupSteps });
    const organization = Organization.create({ name: 'Scouts Demo', period });
    const platform = Platform.create({
        config: PlatformConfig.create({ responsibilities: [MemberResponsibility.create({ name: 'Kassier' })] }),
    });
    const request = vi.fn().mockImplementation(({ path }: { path: string }) => {
        if (path === '/organization' && patchFails) {
            return Promise.reject(new Error('Patch failed'));
        }
        if (path === '/organization') {
            return Promise.resolve({ data: organization });
        }
        if (path === '/organization/admins') {
            return adminsRequest.then(() => ({ data: OrganizationAdmins.create({ users: [] }) }));
        }
        if (failingReviews > 0) {
            failingReviews--;
            return Promise.reject(new Error('Review failed'));
        }
        return Promise.resolve({ data: period });
    });
    const present = vi.fn().mockResolvedValue(undefined);
    const pop = vi.fn().mockResolvedValue(undefined);

    const view = ref<InstanceType<typeof EditResponsibilitiesView> | null>(null);
    render(() => h(EditResponsibilitiesView, { isReview, ref: view }), {
        global: {
            components: { Checkbox, LoadingButton, SaveView, STErrorsDefault, STList, STListItem, STNavigationBar, STToolbar },
            provide: {
                $context: { platform, organization, authenticatedServer: { request }, updateOrganization: vi.fn(), auth: { hasPlatformFullAccess: () => false } },
                $organizationManager: {},
                stamhoofd_app: 'dashboard',
                reactive_navigation_pop: pop,
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: present,
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                    $isMobile: false,
                    $isPhone: false,
                    capitalizeFirstLetter: Formatter.capitalizeFirstLetter.bind(Formatter),
                } as any,
            },
            directives: { tooltip: {}, longPress: {} },
        },
    });

    return {
        pop,
        shouldNavigateAway: () => view.value!.shouldNavigateAway(),
        getRequests: () => request.mock.calls.map(([{ method, path }]) => `${method} ${path}`),
        async changePermissions() {
            document.querySelector<HTMLElement>('.st-list-item .icon.arrow-right-small')!.click();
            await vi.waitFor(() => expect(present).toHaveBeenCalledOnce());
            const { role, saveHandler } = present.mock.calls[0][0].components[0].properties;
            saveHandler(PermissionRoleForResponsibility.patch({ id: role.id, level: PermissionLevel.Read }));
        },
        reviewRequest: `POST /organization/registration-period/${period.id}/setup-steps/review`,
    };
}

async function confirmStep() {
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    await save();
}

async function save() {
    const saveButton = document.querySelector<HTMLButtonElement>('[data-testid="save-button"]')!;
    await vi.waitFor(() => expect(saveButton.disabled).toBe(false));
    saveButton.click();
}

afterEach(() => {
    vi.restoreAllMocks();
});

test('confirming the setup step only saves the review', async () => {
    vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const { getRequests, pop, reviewRequest } = renderView();
    await confirmStep();

    await vi.waitFor(() => expect(pop).toHaveBeenCalled());
    expect(getRequests()).toEqual([reviewRequest]);
});

test('changed permissions are saved before the review', async () => {
    vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const { getRequests, pop, reviewRequest, changePermissions } = renderView();
    await changePermissions();
    await confirmStep();

    await vi.waitFor(() => expect(pop).toHaveBeenCalled());
    expect(getRequests()).toEqual(['PATCH /organization', reviewRequest, 'GET /organization/admins']);
});

test('the step is not reviewed when saving the permissions fails', async () => {
    vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const { getRequests, pop, changePermissions } = renderView({ patchFails: true });
    await changePermissions();
    await confirmStep();

    await vi.waitFor(() => expect(document.body.textContent).toContain('Patch failed'));
    expect(getRequests()).toEqual(['PATCH /organization']);
    expect(pop).not.toHaveBeenCalled();
});

test('only the review is sent again when it failed after saving the permissions', async () => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const { getRequests, pop, reviewRequest, changePermissions } = renderView({ failingReviews: 1 });
    await changePermissions();
    await confirmStep();

    const firstRequests = ['PATCH /organization', reviewRequest];
    await vi.waitFor(() => expect(getRequests()).toEqual(firstRequests));
    expect(pop).not.toHaveBeenCalled();

    // Saving is ignored until the first attempt is finished
    await vi.waitFor(async () => {
        await save();
        expect(confirm).toHaveBeenCalledTimes(2);
    });
    await vi.waitFor(() => expect(pop).toHaveBeenCalled());
    expect(getRequests()).toEqual([...firstRequests, reviewRequest]);
});

test('the view can be closed without a warning once everything is saved', async () => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const { getRequests, changePermissions, shouldNavigateAway } = renderView({ adminsRequest: new Promise(() => {}) });
    await changePermissions();
    await confirmStep();

    await vi.waitFor(() => expect(getRequests()).toContain('GET /organization/admins'));
    expect(await shouldNavigateAway()).toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
});

test('nothing is saved when the confirmation is cancelled', async () => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
    const { getRequests, pop, changePermissions } = renderView();
    await changePermissions();
    await confirmStep();

    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(getRequests()).toEqual([]);
    expect(pop).not.toHaveBeenCalled();
});

test('outside of the setup step only the permissions are saved', async () => {
    const { getRequests, pop, changePermissions } = renderView({ isReview: false });
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    await changePermissions();
    await save();

    await vi.waitFor(() => expect(pop).toHaveBeenCalled());
    expect(getRequests()).toEqual(['PATCH /organization', 'GET /organization/admins']);
});
