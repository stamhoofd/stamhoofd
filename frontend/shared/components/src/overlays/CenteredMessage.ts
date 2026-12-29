import { isSimpleError, isSimpleErrors, SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { reactive } from 'vue';

export type CenteredMessageListener = (centeredMessage: CenteredMessage) => unknown;

type CenteredMessageCheckbox = {
    text: string;
};

type CenteredMessageInput = {
    /** Accessible name of the text field. */
    label: string;
    placeholder?: string;
    /** A field with several lines, where Enter starts a new line. */
    multiline?: boolean;
    value: string;
};

type CenteredMessageDiff = {
    /** Where the red and the green text come from. */
    beforeLabel: string;
    afterLabel: string;
    items: { label: string; before: string; after: string }[];
};

type ConfirmOptions = { title: string; /** See CenteredMessage.icon. */ icon?: string; confirmText: string; description?: string; cancelText?: string; destructive?: boolean; requireCheckbox?: string; availabilityDelay?: number; /** Documentation, linked after the description. */ docs?: string; /** Differences to check, below the description. */ diff?: CenteredMessageDiff };

export class CenteredMessageButton {
    text: string;
    href?: string;
    action: (() => Promise<any>) | null = null;
    type: 'destructive' | 'secundary' | 'primary';
    icon: string | null = null;
    loading = false;
    disabled = false;
    /** Set while the button is temporarily disabled by an availability delay */
    availabilityDelay?: number;
    availableAt?: number;
    /**
     * If true, the button will only be enabled if the checkbox is checked.
     * Do not forget to add a checkbox to the CenteredMessage first.
     */
    requireAcceptCheckbox = false;
    /** If true, the button will only be enabled if the input of the CenteredMessage is not empty. */
    requireInput = false;

    constructor(text: string, settings?: {
        action?: (() => Promise<any>);
        type?: 'destructive' | 'secundary' | 'primary';
        icon?: string;
        href?: string;
        disabled?: boolean;
        requireAcceptCheckbox?: boolean;
        requireInput?: boolean;
    }) {
        this.text = text;
        this.action = settings?.action ?? null;
        this.type = settings?.type ?? 'primary';
        this.icon = settings?.icon ?? null;
        this.href = settings?.href;
        this.disabled = settings?.disabled ?? false;
        this.requireAcceptCheckbox = settings?.requireAcceptCheckbox ?? false;
        this.requireInput = settings?.requireInput ?? false;
    }
}

export class CenteredMessage {
    protected static listeners: Map<any, CenteredMessageListener> = new Map();

    type = 'none';

    /**
     * Decorative icon above the title, such as 'trash'. Only the dialogs on Android and iOS show it, and a `type` with
     * its own icon goes first.
     */
    icon: string | null = null;

    title = '';
    description = '';

    /** Documentation, linked as 'Meer info' after the description. */
    docs: string | null = null;

    buttons: CenteredMessageButton[] = [];
    checkbox?: CenteredMessageCheckbox;
    input?: CenteredMessageInput;
    diff?: CenteredMessageDiff;

    doHide: (() => void) | null = null;

    /** Called once the message is gone, for example to show the next one. */
    onClosed: (() => void) | null = null;

    constructor(title: string, description = '', type = 'none') {
        this.title = title;
        this.description = description;
        this.type = type;
    }

    static fromError(errors: unknown) {
        let simpleErrors: SimpleErrors;
        if (isSimpleError(errors)) {
            simpleErrors = new SimpleErrors(errors);
        } else if (isSimpleErrors(errors)) {
            simpleErrors = errors;
        } else {
            simpleErrors = new SimpleErrors(new SimpleError({
                code: 'unknown_error',
                message: (errors as any).message,
            }));
        }

        if (simpleErrors.hasCode('network_error') || simpleErrors.hasCode('network_timeout')) {
            return new CenteredMessage($t('%gT'), $t('%gU'), 'error');
        }

        return new CenteredMessage(simpleErrors.getHuman(), '', 'error');
    }

    static addListener(owner: any, listener: CenteredMessageListener) {
        this.listeners.set(owner, listener);
    }

    static removeListener(owner: any) {
        this.listeners.delete(owner);
    }

    static callListeners(toast: CenteredMessage) {
        for (const listener of this.listeners.values()) {
            listener(toast);
        }
    }

    addCloseButton(text = $t('%9b'), action?: (() => Promise<any>)) {
        this.buttons.push(new CenteredMessageButton(text, { type: 'secundary', action }));
        return this;
    }

    addButton(button: CenteredMessageButton) {
        this.buttons.push(button);
        return this;
    }

    addCheckbox(checkbox: CenteredMessageCheckbox) {
        this.checkbox = checkbox;
        return this;
    }

    show() {
        CenteredMessage.callListeners(this);
        return this;
    }

    hide() {
        if (this.doHide) {
            this.doHide();
            this.doHide = null;
        }
        return this;
    }

    /**
     * Show confirm/cancel buttons and resolve true/false when a button is chosen.
     * Destructive styling defaults to true. requireCheckbox supplies text for a
     * checkbox that must be accepted before confirming. Requires a message listener.
     */
    static confirm(options: ConfirmOptions): Promise<boolean> {
        return this.show({
            title: options.title,
            icon: options.icon,
            description: options.description,
            docs: options.docs,
            diff: options.diff,
            buttons: [
                {
                    text: options.confirmText,
                    type: (options.destructive ?? true) ? 'destructive' : 'primary',
                    value: true,
                    availabilityDelay: options.availabilityDelay,
                    requireAcceptCheckbox: options.requireCheckbox !== undefined,
                },
                {
                    text: options.cancelText ?? $t('%1Lh'),
                    type: 'secundary',
                    value: false,
                },
            ],
            checkbox: options.requireCheckbox
                ? {
                        text: options.requireCheckbox,
                    }
                : undefined,
        });
    }

    /**
     * Ask for one short text. The message stays open with a loading button while the action runs, and shows its error
     * if it fails. Use InputSheet for a longer text.
     */
    static prompt(options: {
        title: string;
        icon?: string;
        description?: string;
        docs?: string;
        confirmText: string;
        input: Omit<CenteredMessageInput, 'value'> & { /** The text to change. */ value?: string };
        action: (value: string) => Promise<void>;
    }) {
        const message = new CenteredMessage(options.title, options.description);
        message.icon = options.icon ?? null;
        message.docs = options.docs ?? null;
        // Reactive, so the view follows the value and the loading state
        const input = reactive({ ...options.input, value: options.input.value ?? '' });
        message.input = input;
        return message
            .addButton(reactive(new CenteredMessageButton(options.confirmText, {
                action: () => options.action(input.value.trim()),
                requireInput: true,
            })))
            .addCloseButton($t('%1Lh'))
            .show();
    }

    /** Resolve the chosen button's value; displaying/hiding the message alone does not resolve the promise. */
    static show<
        // Some magic to make sure TypeScript infers the return type of the promise based on the value of the buttons
        const Buttons extends readonly {
            text: string;
            value: string | boolean | null;
            type?: 'destructive' | 'primary' | 'secundary';
            icon?: string;
            availabilityDelay?: number;
            requireAcceptCheckbox?: boolean;
        }[],
    >(options: {
        title: string;
        icon?: string;
        description?: string;
        docs?: string;
        diff?: CenteredMessageDiff;
        buttons: Buttons;
        checkbox?: CenteredMessageCheckbox;
    }): Promise<Buttons[number]['value']> {
        return new Promise((resolve) => {
            const message = new CenteredMessage(options.title, options.description);
            message.icon = options.icon ?? null;
            message.docs = options.docs ?? null;
            message.diff = options.diff;

            for (const data of options.buttons) {
                let button = new CenteredMessageButton(data.text, {
                    action: () => {
                        resolve(data.value);
                        return Promise.resolve();
                    },
                    type: data.type as any ?? 'primary',
                    icon: data.icon ?? undefined,
                    disabled: data.availabilityDelay ? true : false,
                    requireAcceptCheckbox: data.requireAcceptCheckbox,
                });
                // Make it reactive, otherwise we cannot alter the loading state here
                button = reactive(button);
                message.addButton(
                    button,
                );

                if (data.availabilityDelay) {
                    const delay = data.availabilityDelay + 300; // 300 ms for delay presenting the message
                    button.availabilityDelay = delay;
                    button.availableAt = Date.now() + delay;
                    setTimeout(() => {
                        button.disabled = false;
                        button.availabilityDelay = undefined;
                        button.availableAt = undefined;
                    }, delay);
                }
            }

            if (options.checkbox) {
                message.addCheckbox(options.checkbox);
            }

            message.show();
        });
    }
}
