import { CenteredMessage, CenteredMessageButton } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { StripeAccount } from '@stamhoofd/structures';
import { sleep } from '@stamhoofd/utility';
import { onBeforeUnmount, reactive, ref } from 'vue';
import { getOpenRequirements, takeStripeVisit } from './stripeVisitStorage';

const checkInterval = 2_500;
/** Most automatic checks of Stripe are done by then. */
const maximumWait = 20_000;
/** Checks can also take a day, so the message closes sooner and the rest of the checking happens in the background. */
const maximumMessageTime = 6_000;
/** Enough to read why the form of Stripe opens again. */
const readingTime = 4_000;
/** The page is normally gone by then. Otherwise the message closes, so nobody gets stuck. */
const leavingTime = 10_000;

/** Stripe can still ask for something, or activate the account, without anybody doing something. */
function isBeingChecked(account: StripeAccount) {
    if (account.isRejected || account.getBlockedText()) {
        return false;
    }
    const isActive = account.meta.charges_enabled && account.meta.payouts_enabled;
    return account.pendingRequirements.length > 0 || (!isActive && !account.missingRequirements.length);
}

/**
 * Stripe checks the data after its form is completed, and can ask for more because of that, such as an identity
 * document. This waits for that check and opens the form again, so nobody has to find out what is still missing.
 */
export function useStripeReturn({ reload, requestFormUrl }: {
    /** Null when it failed. */
    reload: (accountId: string) => Promise<StripeAccount | null>;
    requestFormUrl: (account: StripeAccount) => Promise<string>;
}) {
    /** Until the first answer, to not show a list that is replaced right away. */
    const isChecking = ref(false);
    let message: CenteredMessage | null = null;
    let checkingMessageTimeout: ReturnType<typeof setTimeout> | null = null;
    let isStopped = false;

    function showMessage(title: string, description: string, buttons: CenteredMessageButton[]) {
        if (message) {
            message.title = title;
            message.description = description;
            message.buttons = buttons;
            return;
        }
        // Reactive, because the content changes while the message is visible
        message = reactive(new CenteredMessage(title, description, 'loading')) as CenteredMessage;
        message.buttons = buttons;
        message.show();
    }

    function createStopButton(text: string) {
        return new CenteredMessageButton(text, {
            type: 'secundary',
            action: async () => {
                stop();
            },
        });
    }

    function hideMessage() {
        message?.hide();
        message = null;
    }

    /** Only once: when the message closed, nobody should have to wait again. */
    function showCheckingMessage() {
        if (checkingMessageTimeout) {
            return;
        }
        showMessage($t('Stripe kijkt je gegevens na'), $t('Vaak duurt dit maar enkele seconden.'), [createStopButton($t('Niet wachten'))]);
        checkingMessageTimeout = setTimeout(hideMessage, maximumMessageTime);
    }

    function stop() {
        isStopped = true;
        isChecking.value = false;
    }

    /** Returns the account when Stripe asks for something that wasn't open before the visit. */
    async function waitForNewRequirements(accountId: string, openBefore: string[]): Promise<StripeAccount | null> {
        const end = Date.now() + maximumWait;
        while (!isStopped) {
            const account = await reload(accountId);
            isChecking.value = false;
            if (isStopped) {
                return null;
            }
            if (account) {
                if (!account.meta.details_submitted) {
                    // Left the form to complete it later
                    return null;
                }
                if (account.canCompleteData && getOpenRequirements(account).some(key => !openBefore.includes(key))) {
                    return account;
                }
                if (isBeingChecked(account)) {
                    showCheckingMessage();
                } else {
                    // Keep checking for a moment, because a check can still start
                    hideMessage();
                }
            }
            if (Date.now() + checkInterval > end) {
                return null;
            }
            await sleep(checkInterval);
        }
        return null;
    }

    async function continueAtStripe(account: StripeAccount) {
        if (checkingMessageTimeout) {
            clearTimeout(checkingMessageTimeout);
        }
        const urlRequest = requestFormUrl(account);
        let isLeaving = false;

        const leave = async () => {
            const url = await urlRequest;
            if (isLeaving) {
                // The link only works once
                return;
            }
            isLeaving = true;
            // The browser can restore this page as it was when going back
            window.addEventListener('pageshow', hideMessage, { once: true });
            window.location.href = url;
            await sleep(leavingTime);
        };

        const buttons = [new CenteredMessageButton($t('Doorgaan naar Stripe'), { action: leave }), createStopButton($t('Later'))];
        if (account.needsOnlyIdentityCheck) {
            showMessage($t('Stripe vraagt nog een identiteitsbewijs'), $t('We brengen je terug naar Stripe om dat op te laden.'), buttons);
        } else {
            showMessage($t('Stripe vraagt nog extra gegevens'), $t('We brengen je terug naar Stripe om die aan te vullen.'), buttons);
        }

        await Promise.all([urlRequest, sleep(readingTime)]);
        if (!isStopped && !isLeaving) {
            await leave();
            hideMessage();
        }
    }

    async function handleReturn(accountId: string) {
        isChecking.value = true;
        try {
            const openBefore = await takeStripeVisit(accountId);
            const account = openBefore ? await waitForNewRequirements(accountId, openBefore) : null;
            if (account) {
                await continueAtStripe(account);
            } else {
                hideMessage();
            }
        } catch (e) {
            hideMessage();
            Toast.fromError(e).show();
        } finally {
            isChecking.value = false;
        }
    }

    onBeforeUnmount(() => {
        stop();
        hideMessage();
    });

    return { isChecking, handleReturn };
}
