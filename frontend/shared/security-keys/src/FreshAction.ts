/**
 * Runs an action that needs a fresh login, and runs it again after the user signed in again. How the
 * user signs in is up to the caller (see `useFreshAction` in `@stamhoofd/components`).
 */
export type FreshAction = <T>(action: () => Promise<T>) => Promise<T>;
