import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

// A row of a `Dict[]` list read at an `i64` sum / difference index (`rows[n - 1 - i]`, or a typed int local holding it)
// is the converted row itself, like a counter row: no boxed element read moved out through `into_dict`.
const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h99r05-'));
const base = "export interface Dict { [key: string]: any }\nexport type Str = string | undefined;\nexport default class Exchange {\n"
    + "    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n    safeValue (o: any, k: any, d: any = undefined): any { return o; }\n"
    + "    safeList (dictionaryOrList: any, key: any, defaultValue: any[] = undefined): any[] { return this.safeValue (dictionaryOrList, key, defaultValue); }\n"
    + "    keep (p: any): any { return p; }\n}\n";
let n = 0;
const rs = (body: string) => {
    const dir = path.join (root, 'c' + String (n++));
    fs.mkdirSync (path.join (dir, 'ts/src/base'), { recursive: true });
    fs.writeFileSync (path.join (dir, 'ts/src/base/Exchange.ts'), base);
    fs.writeFileSync (path.join (dir, 'ts/src/venue.ts'), "import Exchange from './base/Exchange.js';\nimport type { Dict, Str } from './base/Exchange.js';\nexport default class venue extends Exchange {\n" + body + "}\n");
    return new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } }).transpileRustByPath (path.join (dir, 'ts/src/venue.ts')).content;
};
afterAll (() => fs.rmSync (root, { recursive: true, force: true }));
const loop = (decl: string, read: string, extra = '') => "    walk (message: Dict) {\n        " + decl + "\n        const length = rows.length;\n        for (let i = 0; i < length; i++) {\n" + read + "            const id = this.safeString (row, 'id');\n            this.keep (id);\n" + extra + "        }\n    }\n";
const typedRows = "const rows: Dict[] = this.safeList (message, 'data', []);";

describe ('h99r05: Dict[] rows read at an arithmetic index', () => {
    test ('a difference index reads the converted row (out of range -> the empty map)', () => {
        const out = rs (loop (typedRows, '            const row = rows[length - 1 - i];\n'));
        expect (out).toContain ('let rows: Vec<crate::value::Dict> = crate::value::dict_rows(');
        expect (out).toContain ('rows.get(((length - 1) - i) as usize).cloned().unwrap_or_default();');
        expect (out).not.toContain ('.into_dict()');
    });
    test ('a typed int local holding the index reads the converted row', () => {
        const out = rs (loop (typedRows, '            const index = length - i - 1;\n            const row = rows[index];\n'));
        expect (out).toContain ('let rows: Vec<crate::value::Dict> = crate::value::dict_rows(');
        expect (out).toContain ('rows.get(index as usize).cloned().unwrap_or_default();');
        expect (out).not.toContain ('.into_dict()');
    });
    test ('a plain counter row keeps its form', () => {
        const out = rs (loop (typedRows, '            const row = rows[i];\n'));
        expect (out).toContain ('rows.get(i as usize).cloned().unwrap_or_default();');
    });
    test ('negative: a string key is not a row index', () => {
        const out = rs ("    pick (message: Dict, key: string) {\n        " + typedRows + "\n        const row = rows[key];\n        const id = this.safeString (row, 'id');\n        this.keep (id);\n        this.keep (rows.length);\n    }\n");
        expect (out).not.toContain ('dict_rows');
    });
    test ('negative: a row whose key is written keeps the list boxed', () => {
        const out = rs (loop (typedRows, '            const row = rows[length - 1 - i];\n', "            row['seen'] = true;\n"));
        expect (out).not.toContain ('dict_rows');
    });
    test ('negative: a list handed on whole keeps the list boxed', () => {
        const out = rs (loop (typedRows, '            const row = rows[length - 1 - i];\n', '            this.keep (rows);\n'));
        expect (out).not.toContain ('dict_rows');
    });
    test ('negative: a list that may be undefined (no default) is not converted', () => {
        const out = rs (loop ("const rows = this.keep (message);", '            const row = rows[length - 1 - i];\n'));
        expect (out).not.toContain ('dict_rows');
    });
});
