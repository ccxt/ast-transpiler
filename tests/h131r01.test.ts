import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

describe('Rust native isDictionary and is_null emission', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h131r01-'));
    afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
    fs.mkdirSync(path.join(tmp, 'ts', 'src', 'base'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'ts', 'src', 'test', 'base'), { recursive: true });
    const baseFile = path.join(tmp, 'ts', 'src', 'base', 'Exchange.ts');
    fs.writeFileSync(baseFile, [
        'export interface Dict { [key: string]: any }',
        'export interface Market { id: string; symbol: string }',
        'export default class Exchange {',
        '    isDictionary (value: any): boolean { return (value !== undefined) && (value !== null) && (typeof value === \'object\') && !Array.isArray (value); }',
        '    safeValue (d: any, k: any, def: any = undefined): any { return d[k] ?? def; }',
        '    safeDict (d: any, k: any, def: any = undefined): Dict | undefined {',
        '        const value = this.safeValue (d, k, def);',
        '        if (this.isDictionary (value)) {',
        '            return value;',
        '        }',
        '        return def;',
        '    }',
        '    async fetchMarkets (params: Dict = {}): Promise<Market[]> { return []; }',
        '    hold (x: any): any { return x; }',
        '}',
        '',
    ].join('\n'));
    const venueFile = path.join(tmp, 'ts', 'src', 'venue.ts');
    fs.writeFileSync(venueFile, [
        "import Exchange from './base/Exchange.js';",
        "import type { Dict } from './base/Exchange.js';",
        'export default class venue extends Exchange {',
        '    checkAll (value: any, other: any) {',
        '        const isObj = Array.isArray (value) || this.isDictionary (value);',
        '        if (isObj) {',
        '            return 1;',
        '        }',
        '        if ((value !== undefined) && this.isDictionary (value)) {',
        '            return 2;',
        '        }',
        '        if (this.isDictionary (value) && (this.safeValue (value, \'data\') !== undefined)) {',
        '            return 3;',
        '        } else if (this.isDictionary (value)) {',
        '            return 4;',
        '        }',
        '        if (other.isDictionary (value)) {',
        '            return 5;',
        '        }',
        '        return 0;',
        '    }',
        '    checkTyped (d: Dict) {',
        '        const sub = this.safeDict (d, \'k\');',
        '        if (this.isDictionary (sub)) {',
        '            return 1;',
        '        }',
        '        const empty: Dict = {};',
        '        if (this.isDictionary (empty)) {',
        '            return 2;',
        '        }',
        '        return 0;',
        '    }',
        '    async checkMarkets () {',
        '        const markets = await this.fetchMarkets ();',
        '        let last = undefined;',
        '        for (let i = 0; i < markets.length; i++) {',
        '            last = this.safeValue (markets, i);',
        '        }',
        '        return this.hold (last);',
        '    }',
        '}',
        '',
    ].join('\n'));
    const testFile = path.join(tmp, 'ts', 'src', 'test', 'base', 'test.isDictionary.ts');
    fs.writeFileSync(testFile, [
        'function testIsDictionary (exchange: any, value: any) {',
        '    if (exchange.isDictionary (value)) {',
        '        return true;',
        '    }',
        '    if (!exchange.isDictionary (value)) {',
        '        return false;',
        '    }',
        '    return exchange.isDictionary ({ \'a\': 1 });',
        '}',
        '',
    ].join('\n'));
    const run = (file: string, typedUnified: string[] = []) => {
        const t = new Transpiler({ verbose: false, rust: { typedUnified, parser: { NUM_LINES_END_FILE: 0 } } });
        t.transpileRustByPath(baseFile);
        return t.transpileRustByPath(file).content;
    };
    test('this.isDictionary emits native matches! without is_dictionary or is_map', () => {
        const out = run(venueFile);
        expect(out).toMatch(/let (?:mut )?isObj: bool = \(matches!\(&value, Value::Arr\(_\)\)\) \|\| \(matches!\(&value, Value::Dict\(_\)\)\);/);
        expect(out).toContain('if (value != Value::Null) && (matches!(&value, Value::Dict(_))) {');
        expect(out).toContain('if (matches!(&value, Value::Dict(_))) && (');
        expect(out).toContain('else if (matches!(&value, Value::Dict(_))) {');
        expect(out).toContain('if (sub.is_some()) {');
        expect(out).toContain('if (true) {');
        expect(out).not.toContain('self.is_dictionary');
        expect(out).not.toContain('self.isDictionary');
        expect(out).not.toContain('.is_map()');
        expect(out).not.toContain('Value::Bool(matches!(&value, Value::Dict(_))).as_bool()');
    });
    test('base Exchange safeDict uses matches! without is_dictionary or is_map', () => {
        const t = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } });
        const out = t.transpileRustByPath(baseFile).content;
        expect(out).toContain('if (matches!(&value, Value::Dict(_))) {');
        expect(out).not.toContain('self.is_dictionary');
        expect(out).not.toContain('.is_map()');
    });
    test('exchange.isDictionary in tests emits native matches! without is_dictionary', () => {
        const out = run(testFile);
        expect(out).toContain('if (matches!(&value, Value::Dict(_))) {');
        expect(out).toContain('if !(matches!(&value, Value::Dict(_))) {');
        expect(out).toContain('Value::Bool(matches!(&Value::Map(');
        expect(out).not.toContain('is_dictionary');
        expect(out).not.toContain('isDictionary');
    });
    test('typed safeValue row read uses !matches!(__row.raw, Value::Null) instead of is_null', () => {
        const out = run(venueFile, ['fetchMarkets']);
        expect(out).toContain('!matches!(__row.raw, Value::Null) && __row.raw.as_str() != Some("")');
        expect(out).not.toContain('.is_null()');
    });
    test('negative: non-exchange receiver keeps its isDictionary call', () => {
        const out = run(venueFile);
        expect(out).toContain('other.isDictionary(value)');
    });
});
