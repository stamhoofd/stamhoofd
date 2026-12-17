/** Shared with the deprecated Checkbox wrapper so both imports keep the same defaults. */
export const checkboxProps = {
    /** Accessible name for a checkbox without visible text. */
    ariaLabel: String,
    /** Legacy fallback for an unlabelled checkbox. */
    name: { type: String, default: '' },
    /** Show just the check mark without its box. */
    onlyLine: Boolean,
    disabled: Boolean,
    /** The parent handles selection. */
    manual: Boolean,
    /** Show a mixed selection independently of the model. */
    indeterminate: Boolean,
    dataTestid: { type: String, default: 'checkbox' },
};
