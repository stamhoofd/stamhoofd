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

    function showMessage(title: string, description: string, buttons: CenteredMessageButton[], type = 'loading') {
        if (message) {
            message.type = type;
            message.title = title;
            message.description = description;
            message.buttons = buttons;
            return;
        }
        // Reactive, because the content changes while the message is visible
        message = reactive(new CenteredMessage(title, description, type)) as CenteredMessage;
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
        showMessage($t('%aIZ'), $t('%aNK'), [createStopButton($t('%aO6'))]);
        checkingMessageTimeout = setTimeout(hideMessage, maximumMessageTime);
    }

    function stop() {
        isStopped = true;
        isChecking.value = false;
    }

    /** Returns the account when Stripe asks for something that wasn't open before the visit. */
    async function waitForNewRequirements(accountId: string, openBefore: string[]): Promise<{ account: StripeAccount; isWaiting: boolean } | null> {
        const end = Date.now() + maximumWait;
        let isFirstCheck = true;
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
                    // Without the message, somebody can already be doing something else
                    return { account, isWaiting: isFirstCheck || message !== null };
                }
                if (isBeingChecked(account)) {
                    showCheckingMessage();
                } else {
                    // Keep checking for a moment, because a check can still start
                    hideMessage();
                }
            }
            isFirstCheck = false;
            if (Date.now() + checkInterval > end) {
                return null;
            }
            await sleep(checkInterval);
        }
        return null;
    }

    /** Only opens Stripe automatically for somebody who is still waiting for the result. */
    async function continueAtStripe(account: StripeAccount, isWaiting: boolean) {
        if (checkingMessageTimeout) {
            clearTimeout(checkingMessageTimeout);
        }
        let urlRequest: Promise<string> | null = null;
        const getUrl = () => urlRequest ??= requestFormUrl(account).catch((e) => {
            // Request it again when somebody retries
            urlRequest = null;
            throw e;
        });
        let isLeaving = false;

        const leave = async () => {
            const url = await getUrl();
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

        const buttons = [new CenteredMessageButton($t('%aLz'), { action: leave }), createStopButton($t('%aHq'))];
        const title = account.needsOnlyIdentityCheck ? $t('%aSD') : $t('%aSk');
        if (!isWaiting) {
            showMessage(title, account.needsOnlyIdentityCheck ? $t('%aMj') : $t('%aS0'), buttons, 'none');
            return;
        }
        showMessage(title, account.needsOnlyIdentityCheck ? $t('%aT5') : $t('%aJK'), buttons);

        await Promise.all([getUrl(), sleep(readingTime)]);
        if (!isStopped && !isLeaving) {
            await leave();
            hideMessage();
        }
    }

    async function handleReturn(accountId: string) {
        isChecking.value = true;
        try {
            const openBefore = await takeStripeVisit(accountId);
            const result = openBefore ? await waitForNewRequirements(accountId, openBefore) : null;
            if (result) {
                await continueAtStripe(result.account, result.isWaiting);
            } else {
                hideMessage();
            }
        } catch (e) {
            hideMessage();
            if (!isStopped) {
                Toast.fromError(e).show();
            }
        } finally {
            isChecking.value = false;
        }
    }

    onBeforeUnmount(() => {
        stop();
        hideMessage();
        window.removeEventListener('pageshow', hideMessage);
        if (checkingMessageTimeout) {
            clearTimeout(checkingMessageTimeout);
        }
    });

    return { isChecking, handleReturn };
}
