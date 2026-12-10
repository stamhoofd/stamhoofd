export function isPermittedBrowserOrigin(origin: string | undefined): boolean {
    return typeof window !== 'undefined' && window.top === window && window.origin !== 'null'
        && window.origin === origin && window.location.origin === origin;
}
