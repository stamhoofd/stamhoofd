import { isDataRetentionEnabled } from '@stamhoofd/structures';
import { computed, onMounted, shallowRef } from 'vue';

import { useFreshAction } from '#auth/useFreshAction.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useAuth } from '#hooks/useAuth.ts';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { loadDataRetentionSettings, saveDataRetentionTerms } from './dataRetentionRequests';
import { DataRetentionTermsEditor } from './DataRetentionTermsEditor';

/**
 * Terms of the record categories of a group, edited together with the group and saved after it.
 *
 * Record categories of a group of an event of the platform belong to the platform, all others to the organization.
 * The editor is only available when the current level owns them and the administrator has full access to it:
 * otherwise the record category does not show the section.
 */
export function useGroupDataRetention(isPlatformEvent: () => boolean) {
    const platform = usePlatform();
    const organization = useOrganization();
    const auth = useAuth();
    const context = useContext();
    const owner = useRequestOwner();
    const runFresh = useFreshAction();

    const editor = shallowRef<DataRetentionTermsEditor | null>(null);

    onMounted(async () => {
        const enabled = isDataRetentionEnabled({
            platformFeatureFlags: platform.value.config.featureFlags,
            organizationFeatureFlags: organization.value ? (organization.value.privateMeta?.featureFlags ?? []) : null,
        });
        const isOwnLevel = isPlatformEvent() === !organization.value;
        const hasFullAccess = organization.value ? auth.hasFullAccess() : auth.hasPlatformFullAccess();
        if (!enabled || !isOwnLevel || !hasFullAccess) {
            return;
        }

        try {
            editor.value = new DataRetentionTermsEditor(await loadDataRetentionSettings(context.value, owner));
        }
        catch (e) {
            console.error(e);
        }
    });

    /**
     * Asks to log in again only when a term changed.
     */
    async function save() {
        const changes = editor.value?.getChanges() ?? [];
        if (!changes.length) {
            return;
        }
        const settings = await runFresh(() => saveDataRetentionTerms(context.value, owner, changes));
        editor.value = new DataRetentionTermsEditor(settings);
    }

    return {
        editor,
        hasChanges: computed(() => editor.value?.hasChanges ?? false),
        save,
    };
}
