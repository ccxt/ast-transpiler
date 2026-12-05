import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

const CACHE = [
    'export class ArrayCache {',
    '    getLimit (symbol: string | undefined, limit: number | undefined): number | undefined { return limit; }',
    '}',
    '',
].join('\n');

const BASE = [
    "export { ArrayCache } from './ws/Cache.js';",
    'export interface Dict { [key: string]: any }',
    'export type Str = string | undefined;',
    'export type Int = number | undefined;',
    'export type List = any[];',
    'export default class Exchange {',
    '    newUpdates: boolean = true;',
    '    options: Dict = {};',
    '    safeDict (d: any, k: any, def: any = undefined): Dict | undefined { return d[k] ?? def; }',
    '    safeList (d: any, k: any, def: any[] = undefined): any[] | undefined { return d[k] ?? def; }',
    '    safeString (d: any, k: any, def: Str = undefined): Str { return d[k] ?? def; }',
    '    watchMultiple (url: any, hashes: any, msg: any, subHashes: any): Promise<any> { return Promise.resolve ([]); }',
    '    filterBySinceLimit (arr: any, since: Int, limit: Int, key: string = "timestamp", tail: boolean = false): any[] { return arr; }',
    '}',
    '',
].join('\n');

const REST_VENUE = [
    "import Exchange from './base/Exchange.js';",
    "import type { Dict, Str, List } from './base/Exchange.js';",
    'export default class venue extends Exchange {',
    '    typedLists (response: Dict) {',
    "        const xs = this.safeList (response, 'data', []);",
    '        const first = this.safeDict (xs, 0);',
    '        const opt = this.safeList (response, "opt");',
    '        const second = this.safeDict (opt, 1, {});',
    '        const xsLen = xs.length;',
    '        const last = this.safeDict (xs, xsLen - 1);',
    '        const out: List = [];',
    "        out.push (this.safeString (first, 'a'));",
    "        out.push (this.safeString (second, 'a'));",
    "        out.push (this.safeString (last, 'a'));",
    '        for (let i = 0; i < xs.length; i++) {',
    '            const row = this.safeDict (xs, i);',
    "            out.push (this.safeString (row, 'a'));",
    '        }',
    '        return out;',
    '    }',
    '    vecAndAssign (response: any, flag: boolean) {',
    '        const vec: List = [];',
    '        vec.push ({ "a": "1" });',
    '        const v0 = this.safeDict (vec, 0);',
    '        let chosen: Dict = {};',
    '        if (flag) {',
    "            const data = this.safeList (response, 'data', []);",
    '            chosen = this.safeDict (data, 0, {});',
    '        } else {',
    "            chosen = this.safeDict (response, 'data', {});",
    '        }',
    "        return [ this.safeString (v0, 'a'), this.safeString (chosen, 'a') ];",
    '    }',
    '    rows (response: Dict) {',
    "        const rows: Dict[] = this.safeList (response, 'data', []);",
    '        const out: List = [];',
    '        for (let i = 0; i < rows.length; i++) {',
    '            const row = rows[i];',
    "            out.push (this.safeString (row, 'a'));",
    '        }',
    '        return out;',
    '    }',
    '    shadowAndValue (items: any[], raw: any) {',
    '        const out: List = [];',
    '        for (let i = 0; i < items.length; i++) {',
    '            const it = this.safeDict (items, i);',
    "            out.push (this.safeString (it, 'id'));",
    '        }',
    '        const info: Dict = { "info": raw };',
    '        for (let j = 0; j < raw.length; j++) {',
    '            const entry = this.safeDict (raw, j);',
    "            out.push (this.safeString (entry, 'id'));",
    '        }',
    '        return [ info, out ];',
    '    }',
    '    dictByListHead (api: any[]) {',
    "        const versions = this.safeDict (this.options, 'versions', {});",
    '        const apiVersions = this.safeDict (versions, this.safeString (api, 0));',
    "        return this.safeString (apiVersions, 'v');",
    '    }',
    '    async promiseAllListSlot (response: Dict) {',
    "        const p1 = this.safeList (response, 'a', []);",
    "        const p2 = this.safeList (response, 'b', []);",
    '        const [ aList, bList ] = await Promise.all ([ p1, p2 ]);',
    '        const out: List = [];',
    '        for (let i = 0; i < bList.length; i++) {',
    '            const item = this.safeDict (bList, i, {});',
    "            out.push (this.safeString (item, 'id'));",
    '        }',
    '        return [ aList, out ];',
    '    }',
    '    negativeNonEmptyDefault (response: Dict, fallback: Dict) {',
    "        const xs = this.safeList (response, 'data', []);",
    '        const kept = this.safeDict (xs, 0, fallback);',
    "        return this.safeString (kept, 'a');",
    '    }',
    '    negativeDictStringKey (response: Dict, key: any) {',
    "        const d = this.safeDict (response, 'data', {});",
    '        const sub = this.safeDict (d, key);',
    "        return this.safeString (sub, 'a');",
    '    }',
    '}',
    '',
].join('\n');

const PRO_VENUE = [
    "import Exchange from '../base/Exchange.js';",
    "import type { ArrayCache, Dict, Int, Str } from '../base/Exchange.js';",
    'export default class provenue extends Exchange {',
    '    async watchTradesForSymbols (symbols: string[], since: Int = undefined, limit: Int = undefined, params: Dict = {}) {',
    '        const trades: ArrayCache = await this.watchMultiple ("wss://x", symbols, {}, symbols);',
    '        const first = this.safeDict (trades, 0);',
    "        const tradeSymbol = this.safeString (first, 'symbol');",
    '        let limitResolved: Int = limit;',
    '        if (this.newUpdates) {',
    '            limitResolved = trades.getLimit (tradeSymbol, limit);',
    '        }',
    "        return this.filterBySinceLimit (trades, since, limitResolved, 'timestamp', true);",
    '    }',
    '}',
    '',
].join('\n');

const TEST_FILE = [
    "import Exchange from '../base/Exchange.js';",
    'export function testSafeDict (exchange: Exchange, xs: any[]) {',
    '    const first = exchange.safeDict (xs, 0);',
    '    return first;',
    '}',
    '',
].join('\n');

describe('H105-R05: native integer-indexed safe_dict_t lowering in Rust', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h105r05-'));
    afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
    fs.mkdirSync(path.join(tmp, 'ts', 'src', 'base', 'ws'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'ts', 'src', 'pro'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'ts', 'src', 'test'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'ts', 'src', 'base', 'ws', 'Cache.ts'), CACHE);
    fs.writeFileSync(path.join(tmp, 'ts', 'src', 'base', 'Exchange.ts'), BASE);
    const restFile = path.join(tmp, 'ts', 'src', 'venue.ts');
    const proFile = path.join(tmp, 'ts', 'src', 'pro', 'provenue.ts');
    const testFile = path.join(tmp, 'ts', 'src', 'test', 'sample.ts');
    fs.writeFileSync(restFile, REST_VENUE);
    fs.writeFileSync(proFile, PRO_VENUE);
    fs.writeFileSync(testFile, TEST_FILE);
    const restOut = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } }).transpileRustByPath(restFile).content;
    const proOut = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } }).transpileRustByPath(proFile).content;
    const testOut = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } }).transpileRustByPath(testFile).content;

    test('lowers List, Option<List>, arithmetic index, and counter loop natively without safeDict/safe_dict_t', () => {
        expect(restOut).toContain('let mut first: crate::value::Dict = (if let Some(Value::Dict(__m)) = xs.get(0) { std::sync::Arc::clone(__m) } else { Default::default() });');
        expect(restOut).toContain('let mut second: crate::value::Dict = (if let Some(Value::Dict(__m)) = opt.as_deref().map(Vec::as_slice).unwrap_or_default().get(1) { std::sync::Arc::clone(__m) } else { Default::default() });');
        expect(restOut).toContain('let mut last: crate::value::Dict = (if let Some(Value::Dict(__m)) = xs.get((xsLen - 1) as usize) { std::sync::Arc::clone(__m) } else { Default::default() });');
        expect(restOut).toContain('let mut row: crate::value::Dict = (if let Some(Value::Dict(__m)) = xs.get(i as usize) { std::sync::Arc::clone(__m) } else { Default::default() });');
    });

    test('lowers Vec<Value>, Dict assignment, Dict[] bracket row, and dict-by-list-head natively', () => {
        expect(restOut).toContain('let mut v0: crate::value::Dict = (if let Some(Value::Dict(__m)) = vec.get(0) { std::sync::Arc::clone(__m) } else { Default::default() });');
        expect(restOut).toContain('chosen = (if let Some(Value::Dict(__m)) = data.get(0) { std::sync::Arc::clone(__m) } else { Default::default() });');
        expect(restOut).toContain('let mut row: crate::value::Dict = (if let Some(Value::Dict(__m)) = rows.get(i as usize) { std::sync::Arc::clone(__m) } else { Default::default() });');
        expect(restOut).toContain('let mut apiVersions: crate::value::Dict = (if let Some(Value::Dict(__m)) = versions.get(api.get(0).and_then(Value::as_text).as_deref().filter(|__s| !__s.is_empty()).unwrap_or("null")) { std::sync::Arc::clone(__m) } else { Default::default() });');
        expect(restOut).toMatch(/let mut item: crate::value::Dict = \(if let Some\(Value::Dict\(__m\)\) = bList(?:\.as_array\(\)\.map\(Vec::as_slice\)\.unwrap_or_default\(\))?\.get\(i as usize\) \{ std::sync::Arc::clone\(__m\) \} else \{ Default::default\(\) \}\);/);
        expect(restOut).not.toContain('self.safe_dict_t(');
    });

    test('lowers shadowed list parameter and Value parameter natively', () => {
        expect(restOut).toContain('let mut it: crate::value::Dict = (if let Some(Value::Dict(__m)) = items.get(i as usize) { std::sync::Arc::clone(__m) } else { Default::default() });');
        expect(restOut).toContain('let mut entry: crate::value::Dict = (if let Some(Value::Dict(__m)) = raw.as_array().map(Vec::as_slice).unwrap_or_default().get(j as usize) { std::sync::Arc::clone(__m) } else { Default::default() });');
    });

    test('types watched ArrayCache local calling getLimit as Option<Cache> and lowers safeDict(trades, 0) via CacheSlot::row', () => {
        expect(proOut).toContain('let mut trades: Option<crate::pro::cache::Cache> =');
        expect(proOut).toContain('let mut first: crate::value::Dict = (if let Value::Dict(__m) = crate::pro::cache::CacheSlot::row(&trades, 0) { __m } else { Default::default() });');
        expect(proOut).not.toContain('safeDict(');
        expect(proOut).not.toContain('safe_dict_t(');
    });

    test('negative: non-empty default and test tier stay untouched; dynamic string key lowered by R06', () => {
        expect(restOut).toMatch(/let mut kept:[^\n]*self\.safeDict\(/);
        expect(restOut).toContain('d.get(key.to_string().as_str())');
        expect(testOut).not.toContain('Value::Dict(__m)');
    });
});
