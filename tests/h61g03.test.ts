import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

// `k in params` on a borrowed dict parameter keyed by a typed string local reads the map's own lookup.
describe('rust in-test of a typed string key on a borrowed dict parameter', () => {
    const BASE = [
        'export interface Dict { [key: string]: any }',
        'export default class Exchange {',
        '    options: Dict = {};',
        '    safeString (obj: any, key: any, defaultValue: string = undefined): string { return obj[key]; }',
        '    safeList (obj: any, key: any, defaultValue: any[] = undefined): any[] { return obj[key]; }',
        '}',
        '',
    ].join('\n');
    const emit = (body: string, rel = 'ts/src/venue.ts') => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h61g03-'));
        const up = rel.split('/').length - 3;
        const venue = [ `import Exchange from '${'../'.repeat(up)}base/Exchange.js';`, `import type { Dict } from '${'../'.repeat(up)}base/Exchange.js';`, 'export default class venue extends Exchange {', body, '}', '' ].join('\n');
        for (const [ name, text ] of Object.entries({ 'ts/src/base/Exchange.ts': BASE, [rel]: venue })) {
            fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
            fs.writeFileSync(path.join(root, name), text);
        }
        const t = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } });
        const out = t.transpileRustByPath(path.join(root, rel)).content;
        fs.rmSync(root, { recursive: true, force: true });
        return out;
    };
    const method = (keyLine: string, test = 'scopeKey in params') => [
        '    requireScope (params: Dict = {}) {',
        "        const query = this.safeString (params, 'query');",
        '        if (query !== undefined) {',
        '            return undefined;',
        '        }',
        "        const names = this.safeList (this.options, 'names', []);",
        '        const namesLength = names.length;',
        "        let extra = '';",
        '        for (let i = 0; i < namesLength; i++) {',
        keyLine,
        `            if (${test}) {`,
        '                return undefined;',
        '            }',
        "            extra = extra + ', ' + this.safeString (names, i, '');",
        '        }',
        '        return extra;',
        '    }',
    ].join('\n');

    const TYPED = "            const scopeKey: string = this.safeString (names, i, '');";

    test('positive: a defaulted string local keys the borrowed map', () => {
        const out = emit(method(TYPED), 'ts/src/prediction/venue.ts');
        expect(out).toContain('if (params.contains_key(scopeKey.as_str())) {');
        expect(out).not.toContain('in_op(');
    });

    test('positive: the same read in a ws file', () => {
        const out = emit(method(TYPED), 'ts/src/pro/venue.ts');
        expect(out).toContain('params.contains_key(scopeKey.as_str())');
        expect(out).not.toContain('in_op(');
    });

    test('negative: an untyped element key is not read as a string', () => {
        const out = emit(method('            const scopeKey = names[i];'), 'ts/src/prediction/venue.ts');
        expect(out).not.toContain('params.contains_key(scopeKey.as_str())');
        expect(out).toContain('let mut scopeKey: Value');
    });

    test('positive: a required dict parameter is borrowed the same way', () => {
        const out = emit(method(TYPED).replace('requireScope (params: Dict = {})', 'requireScope (params: Dict)'), 'ts/src/prediction/venue.ts');
        expect(out).toContain('params.contains_key(scopeKey.as_str())');
    });

    test('negative: a parameter of unknown kind is not read as a map', () => {
        const out = emit(method(TYPED).replace('requireScope (params: Dict = {})', 'requireScope (params: any)'), 'ts/src/prediction/venue.ts');
        expect(out).not.toContain('params.contains_key(scopeKey.as_str())');
    });

    test('negative: a test source keeps its print', () => {
        const out = emit(method(TYPED), 'ts/src/test/venue.ts');
        expect(out).not.toContain('params.contains_key(scopeKey.as_str())');
    });

    test('negative: a literal key still reads the borrowed map directly', () => {
        const out = emit(method(TYPED, "'scope' in params"), 'ts/src/prediction/venue.ts');
        expect(out).toContain('params.contains_key("scope")');
    });
});
