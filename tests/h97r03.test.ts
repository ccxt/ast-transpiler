import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

jest.mock ('module', () => ({ __esModule: true, default: jest.fn () }));

// `this.safeDict (xs, i)` (no default) taken as an optional map, `xs` a local printed as a typed `List`: the element's
// map is read natively in pro / prediction files (`None` out of range or for a non-map); a row `xs[i]` of a declared
// `Dict[]` reads it in every tier. Other receivers and REST `safeDict` rows keep the reader.
const base = "export interface Dict { [key: string]: any }\nexport type Str = string | undefined;\nexport default class Exchange {\n"
    + "    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n    safeValue (o: any, k: any, d: any = undefined): any { return o; }\n"
    + "    safeDict (dictionaryOrList: any, key: any, defaultValue: Dict = undefined): Dict | undefined {\n        const value = this.safeValue (dictionaryOrList, key, defaultValue);\n        return (typeof value === 'object') ? value : defaultValue;\n    }\n"
    + "    safeList (dictionaryOrList: any, key: any, defaultValue: any[] = undefined): any[] { return this.safeValue (dictionaryOrList, key, defaultValue); }\n"
    + "    keep (p: any): any { return p; }\n    sum (...xs: number[]): number { return 0; }\n}\n";
const venue = (body: string): string => "import Exchange from '../base/Exchange.js';\nimport type { Dict, Str } from '../base/Exchange.js';\nexport default class venue extends Exchange {\n" + body + "}\n";
const literalRow = "    topRow (raw: Dict): any {\n        const data = this.safeList (raw, 'data', []);\n        const first = this.safeDict (data, 0);\n        return (first !== undefined) ? this.safeString (first, 'px') : undefined;\n    }\n";
const counterRow = "    rows (raw: Dict): any {\n        const data = this.safeList (raw, 'data', []);\n        const out = [];\n        for (let i = 0; i < data.length; i++) {\n            const row = this.safeDict (data, i);\n            if (row !== undefined) {\n                out.push (this.safeString (row, 'id'));\n            }\n        }\n        return out;\n    }\n";
const written = "    lastRow (raw: Dict): any {\n        const data = this.safeList (raw, 'data', []);\n        let entry = undefined;\n        if (data.length > 0) {\n            entry = this.safeDict (data, 0);\n        }\n        return (entry !== undefined) ? this.safeString (entry, 'px') : undefined;\n    }\n";
const boxedRecv = "    pickRow (raw: Dict): any {\n        const first = this.safeDict (this.keep (raw), 0);\n        return (first !== undefined) ? this.safeString (first, 'px') : undefined;\n    }\n";
const keyedRecv = "    keyed (raw: Dict, id: string): any {\n        const rows = this.safeDict (raw, 'rows', {});\n        const first = this.safeDict (rows, id);\n        return (first !== undefined) ? this.safeString (first, 'px') : undefined;\n    }\n";
const defaulted = "    firstRow (raw: Dict): any {\n        const data = this.safeList (raw, 'data', []);\n        const first = this.safeDict (data, 0, {});\n        return this.safeString (first, 'id');\n    }\n";

const i64Row = "    doubled (raw: Dict): any {\n        const data = this.safeList (raw, 'data', []);\n        const out = [];\n        for (let i = 0; i < data.length; i++) {\n            const at = i * 2;\n            const row = this.safeDict (data, at);\n            if (row !== undefined) {\n                out.push (this.safeString (row, 'id'));\n            }\n        }\n        return out;\n    }\n";
const ternRow = "    only (raw: Dict): any {\n        const data = this.safeList (raw, 'data', []);\n        const n = data.length;\n        const one = (n === 1) ? this.safeDict (data, 0) : undefined;\n        return (one !== undefined) ? this.safeString (one, 'px') : undefined;\n    }\n";
const ternKeyed = "    network (raw: Dict, chain: Str): any {\n        const networksById = this.safeDict (raw, 'networks', {});\n        const entry = (chain === undefined) ? undefined : this.safeDict (networksById, chain);\n        return (entry !== undefined) ? this.safeString (entry, 'px') : undefined;\n    }\n";
const sumRow = "    pair (raw: Dict, at: number): any {\n        const data = this.safeList (raw, 'data', []);\n        const next = this.safeDict (data, this.sum (at, 1));\n        return (next !== undefined) ? this.safeString (next, 'px') : undefined;\n    }\n";

const run = (body: string, rel = 'ts/src/pro/venue.ts'): string => {
    const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h97r03-'));
    const cwd = process.cwd ();
    try {
        for (const dir of [ 'ts/src/base', 'ts/src/pro' ]) fs.mkdirSync (path.join (root, dir), { recursive: true });
        fs.writeFileSync (path.join (root, 'ts/src/base/Exchange.ts'), base);
        fs.writeFileSync (path.join (root, rel), rel.split ('/').length === 3 ? venue (body).replace (/'\.\.\/base\//g, "'./base/") : venue (body));
        process.chdir (root);
        const t = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
        return t.transpileRustByPath (rel).content;
    } finally {
        process.chdir (cwd);
        fs.rmSync (root, { recursive: true, force: true });
    }
};
const native = (x: string, at: string): string => '(match ' + x + '.get(' + at + ') { Some(Value::Dict(__m)) => Some(std::sync::Arc::clone(__m)), _ => None })';

describe ('rust: optional list-row safeDict on a typed List local', () => {
    test ('pro: an i64 local key and a ternary arm read the row natively (fails on the base printer)', () => {
        const out = run (i64Row + ternRow);
        expect (out).toContain (native ('data', 'at as usize'));
        expect (out).toContain ('{ ' + native ('data', '0') + ' } else { None }');
        expect (out).not.toContain ('safe_dict_o(');
    });
    test ('pro: literal and counter rows stay native', () => {
        expect (run (literalRow)).toContain ('first: Option<crate::value::Dict> = ' + native ('data', '0'));
        expect (run (counterRow)).toContain (native ('data', 'i as usize'));
    });
    test ('a ternary arm keyed by a typed string on a never-null map local is native in a REST file (fails on the base printer)', () => {
        const out = run (ternKeyed, 'ts/src/venue.ts');
        expect (out).toContain ('{ None } else { (if let Some(Value::Dict(__m)) = networksById.get(');
        expect (out).not.toContain ('safe_dict_o(');
    });
    test ('negative: the same ternary arm in a pro file keeps the reader', () => {
        expect (run (ternKeyed)).toContain ('{ None } else { self.safe_dict_o(&networksById, ');
    });
    test ('negative: a REST safeDict row keeps the reader', () => {
        expect (run (literalRow + counterRow + written, 'ts/src/venue.ts')).not.toContain ('Some(Value::Dict(__m)) => Some(std::sync::Arc::clone(__m))');
    });
    test ('negative: a boxed receiver, a keyed map receiver and a defaulted row keep their readers', () => {
        expect (run (boxedRecv)).not.toContain ('Some(Value::Dict(__m)) => Some(std::sync::Arc::clone(__m))');
        expect (run (keyedRecv)).not.toContain ('(match rows.get(');
        expect (run (defaulted)).not.toContain ('Some(Value::Dict(__m)) => Some(std::sync::Arc::clone(__m))');
    });
    test ('a later write of the optional local reads the row natively', () => {
        expect (run (written)).toContain ('entry = ' + native ('data', '0'));
    });
});
