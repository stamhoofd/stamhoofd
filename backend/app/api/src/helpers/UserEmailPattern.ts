/**
 * Printable ASCII without spaces, the only email addresses a login looks up. At most 255
 * characters, the size of users.email.
 *
 * users.email is compared case and accent insensitively, so MySQL finds the same account for
 * many spellings (accents, ignored characters, trailing spaces). Within these characters MySQL
 * only treats upper and lower case as equal, so the lowercased address belongs to one account.
 * Do not widen this without the test that checks it against MySQL.
 */
export const USER_EMAIL_PATTERN = /^[\x21-\x7E]{1,255}$/;
