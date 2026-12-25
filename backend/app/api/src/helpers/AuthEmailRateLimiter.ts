import { AuthRateLimiter } from './AuthRateLimiter.js';

export const MAX_AUTH_EMAILS_PER_HOUR = 5;

/**
 * The emails of the authentication flows (a verification code, a password recovery link, the
 * notice that an address already has an account) are all triggered by whoever knows an address,
 * not by its owner, so cap how many of them one address can receive across all API processes.
 */
const authEmailRateLimiter = new AuthRateLimiter({
    scope: 'auth-email',
    limits: [
        {
            limit: MAX_AUTH_EMAILS_PER_HOUR,
            duration: 60 * 60 * 1000,
        },
        {
            limit: 15,
            duration: 24 * 60 * 60 * 1000,
        },
    ],
});

/**
 * Returns false when this address already received too many authentication emails. The caller
 * skips the email and keeps its response unchanged: the requester may not own the address, so
 * reporting the limit would expose whether it is in use.
 */
export function canSendAuthEmail(email: string): Promise<boolean> {
    return authEmailRateLimiter.canSend(email.toLowerCase());
}
