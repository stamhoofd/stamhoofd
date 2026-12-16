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
 *
 * The terms can only be saved once the group and its record categories are saved. A group that is saved with another
 * editor (e.g. a category) passes hidden: that editor does not save terms. A waiting list edited within its group
 * passes the editor of the group as parent: its changes go to the group, which saves them after itself.
 */
export function useGroupDataRetention(
    isPlatformEvent: () => boolean,
    { parent = null, hidden = false }: { parent?: DataRetentionTermsEditor | null; hidden?: boolean } = {},
) {
    const platform = usePlatform();
    const organization = useOrganization();
    const auth = useAuth();
    const context = useContext();
    const owner = useRequestOwner();
    const runFresh = useFreshAction();

    const editor = shallowRef<DataRetentionTermsEditor | null>(hidden ? null : (parent?.copy() ?? null));
    const opened = parent && !hidden ? parent.copy() : null;

    onMounted(async () => {
        if (hidden || parent) {
            return;
        }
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
        } catch (e) {
            console.error(e);
        }
    });

    /**
     * Asks to log in again only when a term changed.
     */
    async function save() {
        if (parent) {
            editor.value?.mergeInto(parent);
            return;
        }
        const changes = editor.value?.getChanges() ?? [];
        if (!changes.length) {
            return;
        }
        const settings = await runFresh(() => saveDataRetentionTerms(context.value, owner, changes));
        editor.value = new DataRetentionTermsEditor(settings);
    }

    return {
        editor,
        hasChanges: computed(() => {
            if (!editor.value) {
                return false;
            }
            return opened ? editor.value.differsFrom(opened) : editor.value.hasChanges;
        }),
        save,
    };
}
