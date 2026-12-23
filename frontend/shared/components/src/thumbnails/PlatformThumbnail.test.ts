import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { File, Image, Platform, PlatformConfig } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import PlatformThumbnail from './PlatformThumbnail.vue';

function createImage(path: string) {
    return Image.create({ source: new File({ id: path, server: location.origin, path, size: 1000 }) });
}

const squareLogo = createImage('square.png');
const squareLogoDark = createImage('square-dark.png');
const horizontalLogo = createImage('horizontal.png');
const organizationLogo = createImage('organization.png');
const organizationLogoDark = createImage('organization-dark.png');

function renderThumbnail(config: Partial<PlatformConfig>, props: { asOrganization?: boolean } = {}) {
    const { container } = render(PlatformThumbnail, {
        props,
        global: { provide: { $context: new SessionContext(null, Platform.create({ config: PlatformConfig.create(config) })) } },
    });
    return { src: container.querySelector('img')?.getAttribute('src'), srcDark: container.querySelector('source')?.getAttribute('srcset') };
}

test('shows the square logo, else the horizontal logo', () => {
    expect(renderThumbnail({ squareLogo, horizontalLogo, organizationLogo }).src).toBe(squareLogo.getPublicPath());
    expect(renderThumbnail({ horizontalLogo }).src).toBe(horizontalLogo.getPublicPath());
});

test('shows the logo of the organization behind the platform with asOrganization', () => {
    expect(renderThumbnail({ squareLogo, organizationLogo }, { asOrganization: true }).src).toBe(organizationLogo.getPublicPath());
    expect(renderThumbnail({ squareLogo }, { asOrganization: true }).src).toBe(squareLogo.getPublicPath());
});

test('has a separate logo for dark mode', () => {
    expect(renderThumbnail({ squareLogo, squareLogoDark }).srcDark).toBe(squareLogoDark.getPublicPath());
    expect(renderThumbnail({ squareLogo }).srcDark).toBeUndefined();
    expect(renderThumbnail({ squareLogo, squareLogoDark, organizationLogo, organizationLogoDark }, { asOrganization: true }).srcDark).toBe(organizationLogoDark.getPublicPath());
});
