import { usePop } from '@stamhoofd/browser-navigation';
import type { DataRetentionSettings } from '@stamhoofd/structures';
import { getDefaultDataRetentionTerm } from '@stamhoofd/structures';
import { computed, ref } from 'vue';

import { useFreshAction } from '#auth/useFreshAction.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useContext } from '#hooks/useContext.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { DataRetentionTermsEditor } from './DataRetentionTermsEditor';
import { saveDataRetentionTerms } from './dataRetentionRequests';
import { getDataRetentionErrorBox, showDataRetentionSavedToast, useDataRetentionContext } from './useDataRetention';

/**
 * Editing, validating and saving the terms of one screen.
 * getShownKeys returns the keys of the screen that can get their own term: those that have one are checked when saving,
 * even when they did not change, because they can conflict with a shorter term of their parent.
 */
export function useDataRetentionTermsForm(
    props: { settings: DataRetentionSettings; onSaved: (settings: DataRetentionSettings) => void },
    getShownKeys: () => string[] = () => [],
) {
    const context = useContext();
    const owner = useRequestOwner();
    const errors = useErrors();
    const pop = usePop();
    const runFresh = useFreshAction();
    const retentionContext = useDataRetentionContext();

    const editor = new DataRetentionTermsEditor(props.settings);
    const saving = ref(false);
    const hasChanges = computed(() => editor.hasChanges);

    /**
     * The input of a term that is required: the own term, or else the default.
     */
    function baseTerm(key: string) {
        return computed({
            get: () => editor.getOwnTerm(key) ?? getDefaultDataRetentionTerm(key) ?? 12,
            set: (months: number) => editor.setOwnTerm(key, months),
        });
    }

    async function save() {
        if (saving.value) {
            return;
        }
        saving.value = true;
        errors.errorBox = null;

        try {
            const changes = editor.getChanges();
            const ownTermKeys = getShownKeys().filter(key => editor.getOwnTerm(key) !== null);
            editor.validate([...changes.map(c => c.key), ...ownTermKeys], retentionContext.value);

            const hasShorterTerms = editor.hasShorterTerms(retentionContext.value);
            const settings = await runFresh(() => saveDataRetentionTerms(context.value, owner, changes));
            props.onSaved(settings);
            showDataRetentionSavedToast(hasShorterTerms);
            await pop({ force: true });
        } catch (e) {
            errors.errorBox = getDataRetentionErrorBox(e);
        }
        saving.value = false;
    }

    async function shouldNavigateAway() {
        if (!hasChanges.value) {
            return true;
        }
        return await CenteredMessage.confirm({
            title: $t('%A0'),
            confirmText: $t('%4X'),
        });
    }

    return { editor, errors, saving, hasChanges, retentionContext, baseTerm, save, shouldNavigateAway };
}
