import logoUrl from '@stamhoofd/assets/images/logo/logo-small.png?url';
import { File, Image, Organization, OrganizationMetaData } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import OrganizationThumbnail from './OrganizationThumbnail.vue';

function renderThumbnail(name: string, meta: Partial<OrganizationMetaData>) {
    return render(OrganizationThumbnail, { props: { organization: Organization.create({ name, meta: OrganizationMetaData.create(meta) }) } }).container.querySelector('.st-thumbnail')!;
}

test('shows the whole logo with fixed corners', () => {
    const squareLogo = Image.create({ source: new File({ id: 'logo', server: location.origin, path: logoUrl.replace(/^\//, ''), size: 1000 }) });
    const thumbnail = renderThumbnail('Scouts Voorbeeld', { squareLogo });

    expect(thumbnail.querySelector('img')?.getAttribute('src')).toBe(squareLogo.getPublicPath());
    expect(thumbnail.getAttribute('data-fit')).toBe('full');
    expect(thumbnail.getAttribute('data-radius')).toBe('fixed');
});

test('shows up to three small letters in the color of an organization without a logo', () => {
    const thumbnail = renderThumbnail('Scouts en Gidsen Voorbeeld', { color: '#d6336c' });

    expect(thumbnail.querySelector('[data-initials]')?.getAttribute('data-initials')).toBe('SEG');
    expect(thumbnail.getAttribute('data-initials-size')).toBe('small');
    expect(thumbnail.hasAttribute('data-colored')).toBe(true);
});
