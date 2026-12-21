import { configs } from 'oxlint-plugin-stamhoofd';

// Only the type-aware rules: ESLint runs all other rules in the frontend.
// Oxlint can not run type-aware rules in Vue files yet, so these are only checked in TypeScript files.
export default configs.frontendTypeAware;
