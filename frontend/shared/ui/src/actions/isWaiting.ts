/** Check the same deadline on the button and on other ways to trigger the action. */
export function isWaiting(availableAt: number | undefined, now = Date.now()) {
    return availableAt !== undefined && now < availableAt;
}
