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
 * Editing, validating and saving terms in a screen with a few terms of its own (documents, emails, accounts, audit logs).
 * getValidatedKeys returns the keys whose own term is shown, so an unchanged child is still checked against its parent.
 */
export function useDataRetentionTermsForm(
    props: { settings: DataRetentionSettings; onSaved: (settings: DataRetentionSettings) => void },
    getValidatedKeys: () => string[] = () => [],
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
            editor.validate([...changes.map(c => c.key), ...getValidatedKeys()], retentionContext.value);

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
        return await CenteredMessage.confirm($t('%A0'), $t('%4X'));
    }

    return { editor, errors, saving, hasChanges, retentionContext, baseTerm, save, shouldNavigateAway };
}
