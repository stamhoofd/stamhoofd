/** A part of a whole as a percentage. Rounded down, so 100% always means everything. */
export function formatProgress(progress: number) {
    return progress > 0 && progress < 0.01 ? '< 1%' : `${Math.floor(progress * 100 + 1e-9)}%`;
}
