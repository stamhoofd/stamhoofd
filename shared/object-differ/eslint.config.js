import eslint from 'eslint-plugin-stamhoofd';

export default [
    ...eslint.configs.shared,
    ...eslint.configs.library,
];
