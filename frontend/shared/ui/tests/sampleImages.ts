/** A square sample image with an emoji on a colored background, like the photo of an age group. */
function sampleImage(emoji: string, background: string) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${background}"/><text x="32" y="36" font-size="48" text-anchor="middle" dominant-baseline="middle">${emoji}</text></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

export const kapoenen = sampleImage('🐿️', '#fdebd3');
export const welpen = sampleImage('🐺', '#e3eaf8');
export const jonggivers = sampleImage('🦊', '#fde2d8');
export const givers = sampleImage('🦅', '#e6f2e2');
export const jins = sampleImage('🐻', '#efe6dc');
export const leiding = sampleImage('🎓', '#e8e6f3');

/** A landscape sample image, like the cover photo of an activity. */
export const weekendCover = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#cfe8f7"/><rect y="60" width="160" height="30" fill="#7fb069"/><text x="80" y="48" font-size="48" text-anchor="middle" dominant-baseline="middle">⛺</text></svg>');

/** A fictional 24 px logo of a payment method, with transparent corners like the partner logos in @stamhoofd/assets. */
export const paymentLogo = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="1" y="5" width="22" height="14" rx="3" fill="#1d4ed8"/><circle cx="9" cy="12" r="4" fill="#f59e0b"/><circle cx="15" cy="12" r="4" fill="#ffffff" fill-opacity="0.8"/></svg>');
