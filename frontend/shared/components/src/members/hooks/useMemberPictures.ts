import type { Image } from '@stamhoofd/structures';
import { LimitedFilteredRequest } from '@stamhoofd/structures';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { ref, watch } from 'vue';
import { useMembersObjectFetcher } from '#fetchers/useMembersObjectFetcher.ts';
import { useFeatureFlag } from '#hooks/useFeatureFlag.ts';

/**
 * The profile pictures, by member id, for a view that only knows the id and name of its members.
 * A member is missing while loading, without a picture and without access to the member.
 */
export function useMemberPictures(getMemberIds: () => string[]): Ref<Map<string, Image>> {
    const fetcher = useMembersObjectFetcher();
    const getFeatureFlag = useFeatureFlag();
    const pictures = ref(new Map()) as Ref<Map<string, Image>>;

    const requested = new Set<string>();

    watch(() => getFeatureFlag(profilePictureFeatureFlag) ? Formatter.uniqueArray(getMemberIds()).sort().join(',') : '', async (key) => {
        const ids = key.split(',').filter(id => id && !requested.has(id));
        ids.forEach(id => requested.add(id));

        // The API returns at most 100 members at once
        for (let i = 0; i < ids.length; i += 100) {
            try {
                const { results } = await fetcher.fetch(new LimitedFilteredRequest({
                    filter: { id: { $in: ids.slice(i, i + 100) } },
                    limit: 100,
                }));
                const loaded = new Map(pictures.value);
                for (const { id, patchedMember } of results) {
                    if (patchedMember.details.profilePicture) {
                        loaded.set(id, patchedMember.details.profilePicture);
                    }
                }
                pictures.value = loaded;
            } catch (e) {
                // Expected without access to members: the view then keeps its icon
                console.warn('Could not load the profile pictures of members', e);
                return;
            }
        }
    }, { immediate: true });

    return pictures;
}
