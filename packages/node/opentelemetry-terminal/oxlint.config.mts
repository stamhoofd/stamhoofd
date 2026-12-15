import eslint from 'eslint-plugin-stamhoofd';
import { createOxlintConfig } from 'oxlint-plugin-stamhoofd';

export default await createOxlintConfig([...eslint.configs.backend, ...eslint.configs.library]);
