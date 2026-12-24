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

/** A fictional line illustration, like the ones in @stamhoofd/assets/images/illustrations. */
function sampleIllustration(shape: string) {
    return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="#0053ff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`);
}

export const groupIllustration = sampleIllustration('<circle cx="22" cy="22" r="9"/><circle cx="44" cy="26" r="7"/><path d="M6 54c0-10 7-16 16-16s16 6 16 16M40 40c9-2 18 3 18 14"/>');
export const paymentIllustration = sampleIllustration('<rect x="6" y="14" width="52" height="36" rx="6"/><path d="M6 26h52M16 40h12"/>');
export const emailIllustration = sampleIllustration('<rect x="6" y="14" width="52" height="36" rx="6"/><path d="m8 18 24 18 24-18"/>');

/** A 24 px flag of three bands, with the same shape as the flags in @stamhoofd/assets. */
function flag(direction: 'horizontal' | 'vertical', colors: [string, string, string]) {
    const bands = colors.map((color, index) => direction === 'vertical'
        ? `<rect x="${2 + index * 20 / 3}" y="4" width="${20 / 3}" height="16" fill="${color}"/>`
        : `<rect x="2" y="${4 + index * 16 / 3}" width="20" height="${16 / 3}" fill="${color}"/>`);
    return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><clipPath id="corners"><rect x="2" y="4" width="20" height="16" rx="3.3"/></clipPath><g clip-path="url(#corners)">${bands.join('')}</g></svg>`);
}

export const belgium = flag('vertical', ['#121212', '#fcd87c', '#e03434']);
export const france = flag('vertical', ['#1543b9', '#ffffff', '#e03434']);
export const netherlands = flag('horizontal', ['#ae1c28', '#ffffff', '#21468b']);
