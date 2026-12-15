import { getCurrentInstance, provide, reactive } from 'vue';
import type { ComponentInternalInstance, InjectionKey } from 'vue';

import { reportException, isSimpleError, isSimpleErrors, SimpleError, type SimpleErrors } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { ErrorBox } from './ErrorBox';
import { Validator } from './Validator';
import { logger } from '../logger';

export type FormErrors = {
    errorBox: ErrorBox | null;
    validator: Validator;
    /**
     * Handles a caught failure so the action can continue. Does not rethrow.
     *
     * @param options - `error` is the original thrown value. Optional `message` is
     * translated, form-level feedback; it replaces the default display, not the error
     * used for reporting. Omit it to preserve validation messages and field placement.
     *
     * @remarks
     * Request cancellation leaves the form unchanged and sends nothing, even with a
     * message. `SimpleError` and `SimpleErrors` (including network failures and timeouts)
     * show request or field feedback without a browser exception report.
     * Other values show a safe generic message unless overridden. Only unexpected
     * `Error` objects are submitted, through the opt-in browser reporter; non-Error
     * values are never uploaded. Do not also rethrow or report the handled exception.
     */
    handle(options: { error: unknown; message?: string }): void;
    clear(): void;
};
export const formErrorsKey: InjectionKey<FormErrors> = Symbol('formErrors');
const forms = new WeakMap<ComponentInternalInstance, FormErrors>();

export function formDisplayError(error: unknown): SimpleError | SimpleErrors {
    if (isSimpleError(error) || isSimpleErrors(error)) return error;
    return new SimpleError({ code: 'unknown_error', message: 'Unexpected form error', human: $t('%aDU') });
}

export function findFormErrors(instance: ComponentInternalInstance | null): FormErrors | undefined {
    while (instance) {
        const form = forms.get(instance);
        if (form) return form;
        instance = instance.parent;
    }
}

export function useErrors(options?: { validator?: Validator | null }): FormErrors {
    const errors = reactive<FormErrors>({
        errorBox: null,
        validator: options?.validator ?? new Validator(),
        handle({ error, message }) {
            if (Request.isAbortError(error)) return;
            const display = message === undefined ? formDisplayError(error) : new SimpleError({ code: 'form_error', message: 'Form action failed', human: message });
            errors.errorBox = new ErrorBox(display);
            void reportException({ error, boundary: 'browser.form', logger });
        },
        clear() {
            errors.errorBox = null;
        },
    });
    const instance = getCurrentInstance();
    if (instance) {
        provide(formErrorsKey, errors);
        forms.set(instance, errors);
    }
    return errors;
}
