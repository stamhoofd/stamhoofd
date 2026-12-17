import type { PropType } from 'vue';

/** Shared with the deprecated Checkbox wrapper so both imports keep the same defaults. */
export const checkboxProps = {
    /** Set on the input, so a `<label for>` elsewhere can toggle it. */
    id: String,
    /** Accessible name for a checkbox without visible text. */
    ariaLabel: String,
    /** Legacy fallback for an unlabelled checkbox. */
    name: { type: String, default: '' },
    /** Show just the check mark without its box. */
    onlyLine: Boolean,
    /** small is 16 px, for compact rows such as menus. medium is 18 px. Ignored with onlyLine. */
    size: { type: String as PropType<'small' | 'medium'>, default: 'medium' },
    disabled: Boolean,
    /** The parent handles selection. */
    manual: Boolean,
    /** Show a mixed selection independently of the model. */
    indeterminate: Boolean,
    dataTestid: { type: String, default: 'checkbox' },
};
