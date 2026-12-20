import type { UseNumberInputOptions } from '@stamhoofd/ui/inputs/useNumberInput.ts';
import { useNumberInput as useNumberInputCore } from '@stamhoofd/ui/inputs/useNumberInput.ts';
import { Formatter } from '@stamhoofd/utility';
import type { ComputedRef } from 'vue';

/** @deprecated Import from `@stamhoofd/ui/inputs/useNumberInput.ts` instead. */
export { useNumberInputText } from '@stamhoofd/ui/inputs/useNumberInput.ts';

/**
 * The number parsing of `@stamhoofd/ui`, with translated error messages for min, max and required.
 */
export function useNumberInput(options: ComputedRef<UseNumberInputOptions & { suffix?: string | null; suffixSingular?: string | null }>) {
    const numberInput = useNumberInputCore(options);

    const validateNumber = (value: number | null): { isValid: false; errorMessage: string } | { isValid: true } => {
        const { required } = options.value;

        if (value === null) {
            if (required) {
                return {
                    isValid: false,
                    errorMessage: $t('%qt'),
                };
            }

            return {
                isValid: true,
            };
        }

        if (isNaN(value)) {
            return {
                isValid: false,
                errorMessage: addOptionalTextToErrorMessage($t('%1Nv'), required),
            };
        }

        const violated = numberInput.getViolatedBound(value);

        if (violated?.bound === 'min') {
            return {
                isValid: false,
                errorMessage: addOptionalTextToErrorMessage($t('%1OG', { min: formatValue(violated.value) }), required),
            };
        }

        if (violated?.bound === 'max') {
            return {
                isValid: false,
                errorMessage: addOptionalTextToErrorMessage($t('%1Oy', { max: formatValue(violated.value) }), required),
            };
        }

        return {
            isValid: true,
        };
    };

    function addOptionalTextToErrorMessage(errorMessage: string, required: boolean): string {
        if (required) {
            return errorMessage;
        }

        const optionalText = $t('%1Nk');
        return errorMessage + optionalText;
    }

    const formatValue = (value: number) => {
        // Use all fraction digits so a min/max bound is never displayed rounded in error messages
        const float = value / numberInput.multipier.value;
        const suffix = (float === 1 ? options.value.suffixSingular : null) ?? options.value.suffix;
        return Formatter.float(float, { maximumFractionDigits: options.value.fractionDigits }) + (suffix ? ' ' + suffix : '');
    };

    return {
        ...numberInput,
        validateNumber,
    };
}
