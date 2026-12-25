import { File, Image, MemberDetails, MembersBlob, MemberWithRegistrationsBlob, Organization, OrganizationPrivateMetaData, PaginatedResponse, Platform, Resolution } from '@stamhoofd/structures';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';
import { useMemberPictures } from './useMemberPictures.ts';

function createMember(id: string, hasPicture: boolean) {
    const file = new File({ id: 'photo', server: 'https://files.example.com', path: `${id}.jpg`, size: 100 });
    const profilePicture = hasPicture ? Image.create({ source: file, resolutions: [new Resolution({ file, width: 240, height: 240 })] }) : null;
    return MemberWithRegistrationsBlob.create({ id, details: MemberDetails.create({ firstName: 'Lotte', profilePicture }) });
}

function setup({ featureFlags = [profilePictureFeatureFlag] as string[], request, memberIds = ['with-picture', 'without-picture'] }: { featureFlags?: string[]; request: ReturnType<typeof vi.fn>; memberIds?: string[] }) {
    const ids = ref(memberIds);
    const { container } = render(defineComponent(() => {
        const pictures = useMemberPictures(() => ids.value);
        return () => h('p', [...pictures.value.keys()].join(', '));
    }), {
        global: {
            provide: {
                $context: {
                    organization: Organization.create({ privateMeta: OrganizationPrivateMetaData.create({ featureFlags }) }),
                    platform: Platform.create({}),
                    authenticatedServer: { request },
                },
            },
        },
    });
    return { ids, container };
}

const respond = () => vi.fn().mockImplementation(() => Promise.resolve({
    data: new PaginatedResponse({ results: MembersBlob.create({ members: [createMember('with-picture', true), createMember('without-picture', false)], organizations: [] }) }),
}));

test('loads the pictures of the members, and only of the new ones when the members change', async () => {
    const request = respond();
    const { container, ids } = setup({ request });

    await expect.poll(() => container.textContent).toBe('with-picture');

    ids.value = ['with-picture', 'without-picture', 'new'];
    await expect.poll(() => request.mock.calls.length).toBe(2);
    expect(request.mock.calls[1]![0].query.filter).toEqual({ id: { $in: ['new'] } });
});

test('asks nothing without the feature flag, and shows no picture without access to the members', async () => {
    const request = respond();
    const { container } = setup({ featureFlags: [], request });
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(request).not.toHaveBeenCalled();
    expect(container.textContent).toBe('');

    const forbidden = vi.fn().mockRejectedValue(new Error('No access'));
    const withoutAccess = setup({ request: forbidden });
    await expect.poll(() => forbidden.mock.calls.length).toBe(1);
    expect(withoutAccess.container.textContent).toBe('');
});

test('asks for at most 100 members at once', async () => {
    const request = respond();
    setup({ request, memberIds: Array.from({ length: 101 }, (_, index) => `member-${index}`) });

    await expect.poll(() => request.mock.calls.length).toBe(2);
    expect(request.mock.calls.map(([{ query }]) => query.filter.id.$in.length)).toEqual([100, 1]);
});
