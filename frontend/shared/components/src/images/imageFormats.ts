/** A format the user can choose at once while cropping */
export type ImageFormat = {
    width: number;
    height: number;
};

export const squareImageFormats: ImageFormat[] = [{ width: 1, height: 1 }];

/** Shown in full above a page */
export const coverPhotoFormats: ImageFormat[] = [
    { width: 3, height: 1 },
    { width: 2, height: 1 },
    { width: 16, height: 9 },
    { width: 3, height: 2 },
];

/** Fills the left part of the login page, next to the form: a square on a large screen, and higher on a small one */
export const loginCoverFormats: ImageFormat[] = [
    { width: 1, height: 1 },
    { width: 4, height: 5 },
    { width: 3, height: 4 },
];

/** The size we recommend, so the banners of all sponsors are equally high */
export const sponsorBannerFormats: ImageFormat[] = [{ width: 1104, height: 450 }];

export const horizontalLogoFormats: ImageFormat[] = [
    { width: 4, height: 1 },
    { width: 3, height: 1 },
    { width: 2, height: 1 },
];

/** For an input without its own formats */
export const defaultImageFormats: ImageFormat[] = [
    { width: 1, height: 1 },
    { width: 4, height: 3 },
    { width: 3, height: 2 },
    { width: 16, height: 9 },
    { width: 3, height: 4 },
    { width: 2, height: 3 },
    { width: 9, height: 16 },
];
