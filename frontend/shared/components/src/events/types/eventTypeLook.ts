/** The icon and color of an event type, with a neutral look as long as nobody chose them. */
export function getEventTypeLook({ icon, color }: { icon: string | null; color: string | null }) {
    return {
        icon: icon ?? 'calendar',
        color: color ?? '#5e6b7a',
    };
}
