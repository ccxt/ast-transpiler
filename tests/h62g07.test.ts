import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks, installCcxtGoLocalTypes } from '../src/transpiler';

// `const row = this.safeList (xs, i, [])` inside the counting loop over a read-only JSON list xs
describe ('h62g07 bounded list row read', () => {
    const BASE = [
        'export class Exchange {',
        '    safeList (a, b, c?): any { return c; }',
        '    safeDict (a, b, c?): any { return c; }',
        '    safeString (a, b, c?): string { return c; }',
        '    toArray (a: any): any[] { return a; }',
        '    omit (a: any, b: any): any { return a; }',
        '    extend (...args: any[]): any { return {}; }',
        '    async request (path: string, params: any = {}): Promise<any> { return {}; }',
        '}',
        '',
    ].join ('\n');
    const HEADER = 'import { Exchange } from \'./base/Exchange\';\ntype Dict = {[key: string]: any};\ntype List = any[];\n';
    const STUB = '    async publicGetRows (params = {}): Promise<any> { return this.request (\'rows\', params); }\n'
        + '    parseRow (row: List) { return row.length; }\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h62g07-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (src, 'ex.ts'), HEADER + 'export class ex extends Exchange {\n' + STUB + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            installCcxtGoLocalTypes (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const method = (list: string, loop: string, extra = ''): string => [
        '    async fetchRows (params: Dict = {}) {',
        '        const response = await this.publicGetRows (params);',
        list,
        '        const out: List = [];',
        extra,
        loop,
        '        return out;',
        '    }',
        '',
    ].join ('\n');
    const KEYED = '        const data = this.safeList (response, \'data\', []) as List;';
    const ARRAY = '        const data: List = this.toArray (response);';
    const LOOP = '        for (let i = 0; i < data.length; i++) {\n            const row = this.safeList (data, i, []);\n            out.push (this.parseRow (row));\n        }';

    test ('keyed JSON list: the row is the comma-ok element with the empty fallback (fails on the base printer)', () => {
        const out = print (method (KEYED, LOOP));
        expect (out).toContain ('var row, _ = data[i].([]any)');
        expect (out).toContain ('if row == nil {\n\t\t\trow = []any{}');
        expect (out).not.toContain ('SafeListSlice(data, i');
        expect (out).toContain ('ParseRow(row []any)');
    });

    test ('toArray of the endpoint response: the same read (fails on the base printer)', () => {
        const out = print (method (ARRAY, LOOP));
        expect (out).toContain ('var row, _ = data[i].([]any)');
        expect (out).toContain ('if row == nil {');
        expect (out).not.toContain ('SafeListSlice(data, i');
    });

    test ('negative: an index that is not the counter of a loop over the list keeps the reader', () => {
        const loop = '        for (let i = 0; i < out.length; i++) {\n            const row = this.safeList (data, i, []);\n            out.push (this.parseRow (row));\n        }';
        const out = print (method (KEYED, loop));
        expect (out).not.toContain ('data[i].([]any)');
        expect (out).toContain ('(data, i, []any{})');
    });

    test ('negative: a list that is appended to keeps the reader', () => {
        const out = print (method (KEYED, LOOP, '        data.push ([]);'));
        expect (out).not.toContain ('data[i].([]any)');
    });

    test ('negative: a toArray list whose source is written into keeps the reader', () => {
        const out = print (method (ARRAY, LOOP, '        response[\'k\'] = 1;'));
        expect (out).not.toContain ('data[i].([]any)');
    });

    test ('negative: a toArray list over a parameter (not decoded JSON) keeps the reader', () => {
        const body = '    rows (response: any) {\n        const data: List = this.toArray (response);\n        const out: List = [];\n' + LOOP + '\n        return out;\n    }\n';
        const out = print (body);
        expect (out).not.toContain ('data[i].([]any)');
    });

    test ('negative: a read with no default keeps its nil answer', () => {
        const loop = '        for (let i = 0; i < data.length; i++) {\n            const row = this.safeList (data, i);\n            if (row !== undefined) {\n                out.push (row);\n            }\n        }';
        const out = print (method (KEYED, loop));
        expect (out).not.toContain ('row = []any{}');
    });

    test ('negative: a required string parameter is untouched', () => {
        const body = '    label (name: string, rows: List) {\n        return name + \'-\' + rows.length.toString ();\n    }\n    use () {\n        const xs: List = [];\n        return this.label (\'a\', xs);\n    }\n';
        const out = print (body);
        expect (out).toContain ('name string');
        expect (out).not.toContain ('name *string');
    });
});
