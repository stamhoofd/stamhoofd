import path from 'node:path';
import { ESLint } from 'eslint';
import { createFormattingESLint } from '../src/format.js';
import { sourceExtensions } from '../src/ownership.js';

const args = process.argv.slice(2);
const separator = args.indexOf('--');
const scoped = separator !== -1;
const fix = (scoped ? args.slice(0, separator) : args).includes('--fix');
const files = scoped
    ? args.slice(separator + 1).filter(file => sourceExtensions.includes(path.extname(file).slice(1)))
    : [`**/*.{${sourceExtensions.join(',')}}`];

if (files.length > 0) {
    const eslint = createFormattingESLint({ cwd: process.cwd(), fix, scoped });
    const results = await eslint.lintFiles(files);
    if (fix) await ESLint.outputFixes(results);
    const formatter = await eslint.loadFormatter('stylish');
    const output = formatter.format(results);
    if (output) console.log(output);
    if (results.some(result => result.errorCount || result.warningCount)) process.exitCode = 1;
}
