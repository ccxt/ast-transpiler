import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

// `this.safeDict (m, k)` (no default) on a REST venue method's map parameter bound as a plain map reference, keyed by a
// string local: read in place; other parameters, keys and tiers keep the reader.
const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h99r04-'));
const base = "export interface Dict { [key: string]: any }\nexport type Str = string | undefined;\nexport default class Exchange {\n"
    + "    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n    safeValue (o: any, k: any, d: any = undefined): any { return o; }\n"
    + "    safeDict (dictionaryOrList: any, key: any, defaultValue: Dict = undefined): Dict | undefined {\n        const value = this.safeValue (dictionaryOrList, key, defaultValue);\n        return (typeof value === 'object') ? value : defaultValue;\n    }\n"
    + "    indexBy (o: any, k: any): Dict { return o; }\n    extend (...args: any[]): any { return args; }\n    keep (p: any): any { return p; }\n}\n";
let n = 0;
const rs = (body: string, rel = 'ts/src/venue.ts') => {
    const dir = path.join (root, 'c' + String (n++));
    for (const d of [ 'ts/src/base', 'ts/src/pro' ]) fs.mkdirSync (path.join (dir, d), { recursive: true });
    fs.writeFileSync (path.join (dir, 'ts/src/base/Exchange.ts'), base);
    const imp = rel.includes ('/pro/') ? '../base/Exchange.js' : './base/Exchange.js';
    fs.writeFileSync (path.join (dir, rel), "import Exchange from '" + imp + "';\nimport type { Dict, Str } from '" + imp + "';\nexport default class venue extends Exchange {\n" + body + "}\n");
    const typed = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
    return typed.transpileRustByPath (path.join (dir, rel)).content;
};
afterAll (() => fs.rmSync (root, { recursive: true, force: true }));
const merge = (param: string, key: string, read: string) => "    mergeBreak (entry: Dict, " + param + "): Dict {\n        const breakKey" + key + ";\n        const breakEntry = " + read + ";\n        const extra: Dict = {};\n        if (breakEntry !== undefined) {\n            extra['breakPrice'] = this.safeString (breakEntry, 'breakPrice');\n        }\n        return this.extend (entry, extra);\n    }\n"
    + "    parseRows (response: Dict) {\n        const bySide = this.indexBy (response, 'side');\n        return this.mergeBreak (response, bySide" + (param.includes ('at:') ? ', 1' : '') + ");\n    }\n";
const strKey = ": string = this.safeString (entry, 'symbol', '') + '_' + this.safeString (entry, 'side', '')";
const native = '(if let Some(Value::Dict(__m)) = bySide.get(breakKey.as_str()) { Some(std::sync::Arc::clone(__m)) } else { None })';

describe ('h99r04: REST safeDict on a map-reference parameter', () => {
    test ('a string local key on a map parameter reads in place (missing key / non-map -> None)', () => {
        const out = rs (merge ('bySide: Dict', strKey, 'this.safeDict (bySide, breakKey)'));
        if (process.env.H99R04_DUMP) fs.writeFileSync (process.env.H99R04_DUMP, out);
        expect (out).toContain ('bySide: &indexmap::IndexMap<String, Value>');
        expect (out).toContain (native);
        expect (out).not.toMatch (/safe(_d|D)ict\(&?bySide/);
    });
    test ('negative: a boxed parameter keeps the reader', () => {
        const out = rs (merge ('bySide: any', strKey, 'this.safeDict (bySide, breakKey)'));
        expect (out).not.toContain ('bySide.get(');
    });
    test ('negative: an inline expression key and a defaulted read keep the reader', () => {
        expect (rs (merge ('bySide: Dict', strKey, "this.safeDict (bySide, this.safeString (entry, 'symbol', '') + '_')"))).not.toContain ('= bySide.get(');
        expect (rs (merge ('bySide: Dict', strKey, "this.safeDict (bySide, breakKey, { 'a': 1 })"))).not.toContain ('= bySide.get(');
    });
    test ('negative: a numeric key keeps the reader', () => {
        expect (rs (merge ('bySide: Dict, at: number', strKey, 'this.safeDict (bySide, at)'))).not.toContain ('= bySide.get(');
    });
    test ('negative: a pro venue file keeps the reader', () => {
        expect (rs (merge ('bySide: Dict', strKey, 'this.safeDict (bySide, breakKey)'), 'ts/src/pro/venue.ts')).not.toContain (native);
    });
});
