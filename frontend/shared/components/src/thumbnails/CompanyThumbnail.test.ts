import { Company } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import CompanyThumbnail from './CompanyThumbnail.vue';

test('a company with a company or VAT number has another icon than an association without one', () => {
    const icon = (company: Company) => render(CompanyThumbnail, { props: { company } }).container.querySelector('.fallback-icon')!.classList;

    expect(icon(Company.create({ companyNumber: '0000000097' }))).toContain('company');
    expect(icon(Company.create({ VATNumber: 'BE0000000097' }))).toContain('company');
    expect(icon(Company.create({}))).toContain('team');
});

test('only the default company has a green check', () => {
    const badge = (isDefault: boolean) => render(CompanyThumbnail, { props: { company: Company.create({}), isDefault } }).container.querySelector('.badge .icon.success');

    expect(badge(true)?.getAttribute('data-variant')).toBe('success');
    expect(badge(false)).toBeNull();
});
