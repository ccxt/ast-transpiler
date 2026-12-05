import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

// `this.safeDict (d, k)` (no default) on a REST venue: a plain map local keyed by a typed market's id or an integer
// literal, and a row of a list parameter bound as a slice, read natively; other receivers and keys keep the reader.
const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h98r04-'));
const base = "export interface Dict { [key: string]: any }\nexport type Str = string | undefined;\nexport interface Market { id: Str; symbol: string; spot: boolean; info: any }\nexport default class Exchange {\n    markets: Dict = {};\n"
    + "    market (symbol: Str): Market {\n        return this.markets[symbol];\n    }\n"
    + "    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n    safeValue (o: any, k: any, d: any = undefined): any { return o; }\n"
    + "    safeDict (dictionaryOrList: any, key: any, defaultValue: Dict = undefined): Dict | undefined {\n        const value = this.safeValue (dictionaryOrList, key, defaultValue);\n        return (typeof value === 'object') ? value : defaultValue;\n    }\n"
    + "    safeList (dictionaryOrList: any, key: any, defaultValue: any[] = undefined): any[] { return this.safeValue (dictionaryOrList, key, defaultValue); }\n"
    + "    indexBy (o: any, k: any): Dict { return o; }\n    keep (p: any): any { return p; }\n}\n";
let n = 0;
const rs = (body: string, rel = 'ts/src/venue.ts') => {
    const dir = path.join (root, 'c' + String (n++));
    for (const d of [ 'ts/src/base', 'ts/src/pro' ]) fs.mkdirSync (path.join (dir, d), { recursive: true });
    fs.writeFileSync (path.join (dir, 'ts/src/base/Exchange.ts'), base);
    const imp = rel.includes ('/pro/') ? '../base/Exchange.js' : './base/Exchange.js';
    fs.writeFileSync (path.join (dir, rel), "import Exchange from '" + imp + "';\nimport type { Dict, Str } from '" + imp + "';\nexport default class venue extends Exchange {\n" + body + "}\n");
    const typed = new Transpiler ({ 'verbose': false, 'rust': { 'typedUnified': [ 'market' ], 'parser': { 'NUM_LINES_END_FILE': 0 } } });
    return typed.transpileRustByPath (path.join (dir, rel)).content;
};
afterAll (() => fs.rmSync (root, { recursive: true, force: true }));
const byId = (key: string) => "    fee (symbol: string, response: any) {\n        const market = this.market (symbol);\n        const feesById = this.indexBy (response, 'pair');\n        const fee = this.safeDict (feesById, " + key + ");\n        if (fee === undefined) {\n            return undefined;\n        }\n        return this.safeString (fee, 'x');\n    }\n";
const literal = (recv: string) => "    first (response: Dict) {\n        const rates = " + recv + ";\n        const first = this.safeDict (rates, 0);\n        if (first === undefined) {\n            return undefined;\n        }\n        return this.safeString (first, 'x');\n    }\n";
const rows = (key: string, extra = '') => "    parseRows (response: any[], at: number) {\n        const out = [];\n        for (let i = 0; i < response.length; i++) {\n            const item = this.safeDict (response, " + key + extra + ");\n            if (item !== undefined) {\n                out.push (this.keep (item));\n            }\n        }\n        return out;\n    }\n";
const vecRows = (init: string) => "    pick (response: Dict) {\n        const found = " + init + ";\n        for (let i = 0; i < found.length; i++) {\n            const item = this.safeDict (found, i);\n            if (item !== undefined) {\n                return item;\n            }\n        }\n        return undefined;\n    }\n";
const row = /\(match response\.get\(i as usize\) \{ Some\(Value::Dict\(__m\)\) => Some\(std::sync::Arc::clone\(__m\)\), _ => None \}\)/;

describe ('h98r04: REST safeDict keyed reads without the boxed reader', () => {
    test ('a market id key on an indexBy map (missing key / None id / non-map -> None)', () => {
        const out = rs (byId ("market['id']"));
        expect (out).toContain ('(if let Some(Value::Dict(__m)) = feesById.get((market).id.as_deref().unwrap_or("null")) { Some(std::sync::Arc::clone(__m)) } else { None })');
        expect (out).not.toMatch (/safe_dict_o\(&feesById|safe(_d|D)ict\(&feesById/);
    });
    test ('an integer literal key on a map local reads by its text', () => {
        const out = rs (literal ("this.indexBy (response, 'k')"));
        expect (out).toContain ('(if let Some(Value::Dict(__m)) = rates.get("0") { Some(std::sync::Arc::clone(__m)) } else { None })');
    });
    test ('a counter row of a list parameter slice (out of range / non-map -> None)', () => {
        const out = rs (rows ('i'));
        expect (out).toMatch (row);
        expect (out).not.toMatch (/safe_dict_o\(response|safe(_d|D)ict\(response/);
    });
    test ('a counter row of a local held as a vector of boxed rows', () => {
        const out = rs (vecRows ("this.safeList (response, 'data') as any[]"));
        expect (out).toContain ('let mut found: Vec<Value> = ');
        expect (out).toContain ('(match found.get(i as usize) { Some(Value::Dict(__m)) => Some(std::sync::Arc::clone(__m)), _ => None })');
    });
    test ('negative: a boxed local keeps the reader', () => {
        const out = rs (vecRows ('this.keep (response)'));
        expect (out).not.toContain ('let mut found: Vec<Value> = ');
        expect (out).not.toContain ('(match found.get(i as usize)');
    });
    test ('negative: another market field and a symbol key keep the reader', () => {
        expect (rs (byId ("market['info']"))).not.toContain ('if let Some(Value::Dict(__m)) = feesById.get(');
        expect (rs (byId ("market['symbol']"))).not.toContain ('feesById.get((market)');
    });
    test ('negative: a boxed receiver keeps the reader for a literal key', () => {
        expect (rs (literal ('this.keep (response)'))).not.toContain ('rates.get("0")');
    });
    test ('negative: a defaulted row and a non-counter key keep the reader', () => {
        expect (rs (rows ('i', ', {}'))).not.toMatch (row);
        expect (rs (rows ('at'))).not.toMatch (/response\.get\(at/);
    });
});
