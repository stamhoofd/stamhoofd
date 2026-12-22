import type { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { inject, ref, watch } from 'vue';
import type { Ref } from 'vue';

import { ErrorBox } from './ErrorBox';
import { formErrorsKey } from './useErrors';

/**
 * The errors of `errorFields` that a field shows below itself.
 *
 * `errorBox` returns the boxes to read from. When it returns `undefined`, the nearest form registered with
 * `useErrors()` is used; `null` disables that fallback. New errors scroll `element` into view, unless the focus is
 * already inside it.
 */
export function useInputErrors(options: {
    errorFields: () => string;
    errorBox: () => ErrorBox | ErrorBox[] | null | undefined;
    element: () => HTMLElement | null | undefined;
}): Ref<SimpleError[]> {
    const errors = ref<SimpleError[]>([]);
    const form = inject(formErrorsKey, null);

    watch(() => {
        const errorBox = options.errorBox();
        return errorBox === undefined ? form?.errorBox : errorBox;
    }, (val) => {
        ErrorBox.sendUpdateEventIfNeeded();
        if (!val) {
            errors.value = [];
            return;
        }
        const arr = Array.isArray(val) ? val : [val];
        if (arr.length === 0) {
            errors.value = [];
            return;
        }
        const errorFields = options.errorFields();
        const newArray: SimpleError[] = [];
        for (const errorBox of arr) {
            if (errorFields === '') {
                continue;
            }
            let errorList: SimpleErrors;

            if (errorFields === '*') {
                errorList = errorBox.remaining;
            } else {
                errorList = errorBox.forFields(errorFields.split(','));
            }

            newArray.push(...errorList.errors);

            // If no input element currently focused
            const el = options.element();
            if (!el) {
                continue;
            }
            if (document.activeElement && el.contains(document.activeElement)) {
                continue;
            }
            ErrorBox.scrollTo(newArray, el);
        }
        errors.value = newArray;
    }, { immediate: true });

    return errors;
}
