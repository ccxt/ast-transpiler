import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const emit = (source: string): string => {
    const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h65g14-'));
    const cwd = process.cwd ();
    try {
        const file = path.join (dir, 'ts', 'src', 'base', 'Exchange.ts');
        fs.mkdirSync (path.dirname (file), { 'recursive': true });
        fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
        fs.writeFileSync (file, source);
        process.chdir (dir);
        const table = { 'parseRows': { 0: '[]any' } };
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'unifiedSliceParams': table } });
        installCcxtGoHooks (t.goTranspiler);
        return t.transpileGoByPath (file).content;
    } finally {
        process.chdir (cwd);
        fs.rmSync (dir, { 'recursive': true, 'force': true });
    }
};

// a row of a `[]any` parameter handed to a dictionary slot inside a loop over the parameter's own length
describe ('h65g14: bounded []any parameter row read into a dictionary slot', () => {
    const HEAD = 'export type Dict = { [key: string]: any };\nexport type NullableDict = Dict | undefined;\n'
        + 'export default class Exchange {\n'
        + '    parseRow (row: Dict): Dict { return row; }\n'
        + '    parseMaybe (row: NullableDict): Dict { return {}; }\n'
        + '    parseLoose (row: any): Dict { return {}; }\n'
        + '    parseText (row: string): Dict { return {}; }\n';
    const print = (body: string): string => emit (HEAD + body + '}\n');
    const loop = (read: string, bound = 'rows.length', pre = ''): string => '    parseRows (rows: any[]): any[] {\n        const result = [];\n'
        + '        for (let i = 0; i < ' + bound + '; i++) {\n' + pre + '            result.push (' + read + ');\n        }\n        return result;\n    }\n';
    test ('a Dict slot reads the element natively (fails on the base printer)', () => {
        const out = print (loop ('this.parseRow (rows[i])'));
        expect (out).toContain ('ParseRows(rows []any)');
        expect (out).toContain ('ParseRow(rows[i])');
        expect (out).not.toContain ('GetValue(rows');
        expect (out).not.toContain ('DerefScalar(');
    });
    test ('a nullable Dict slot reads the element natively too', () => {
        const out = print (loop ('this.parseMaybe (rows[i])'));
        expect (out).toContain ('ParseMaybe(rows[i])');
        expect (out).not.toContain ('GetValue(rows');
    });
    test ('negative: an `any` slot keeps the helper (wrong kind is not excluded)', () => {
        const out = print (loop ('this.parseLoose (rows[i])'));
        expect (out).toContain ('GetValue(rows, i)');
    });
    test ('negative: a string slot keeps the helper', () => {
        const out = print (loop ('this.parseText (rows[i])'));
        expect (out).not.toContain ('ParseText(rows[i])');
    });
    test ('negative: a read outside a loop over the list length keeps the helper (missing index)', () => {
        const out = print (loop ('this.parseRow (rows[i])', '10'));
        expect (out).toContain ('GetValue(rows, i)');
        const literal = print ('    parseRows (rows: any[]): Dict {\n        return this.parseRow (rows[0]);\n    }\n');
        expect (literal).toContain ('GetValue(rows, 0)');
    });
    test ('negative: a list rebound inside the loop keeps the helper (mutation)', () => {
        const out = print (loop ('this.parseRow (rows[i])', 'rows.length', '            rows = [];\n'));
        expect (out).not.toContain ('ParseRow(rows[i])');
    });
    test ('negative: a plain local read of the element keeps the helper', () => {
        const out = print (loop ('entry', 'rows.length', '            const entry = rows[i];\n'));
        expect (out).toContain ('GetValue(rows, i)');
    });
});
