import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const emit = (source: string): string => {
    const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h97g04-'));
    const cwd = process.cwd ();
    try {
        const file = path.join (dir, 'ts', 'src', 'base', 'Exchange.ts');
        fs.mkdirSync (path.dirname (file), { 'recursive': true });
        fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
        fs.writeFileSync (file, source);
        process.chdir (dir);
        const table = { 'parseList': { 0: '[]any' } };
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'unifiedSliceParams': table } });
        installCcxtGoHooks (t.goTranspiler);
        return t.transpileGoByPath (file).content;
    } finally {
        process.chdir (cwd);
        fs.rmSync (dir, { 'recursive': true, 'force': true });
    }
};

const HEAD = 'export type Dict = { [key: string]: any };\n'
    + 'export default class Exchange {\n'
    + '    safeDict (a: any, b: any, c?: any): Dict { return undefined; }\n'
    + '    safeString (a: any, b: any, c?: any): string { return undefined; }\n'
    + '    extend (a: any, b?: any): Dict { return a; }\n'
    + '    parseRow (row: Dict, other: Dict): Dict { return row; }\n'
    + '    parseDict (data: any): Dict { return {}; }\n'
    + '    parseJson (text: any): any { return undefined; }\n'
    + '    parseList (data: Dict[]): Dict {\n        const n = data.length;\n        return { \'n\': n };\n    }\n';
const print = (body: string): string => emit (HEAD + body + '}\n');

describe ('h97g04: lengths of lists the printer already proved', () => {
    const grouped = (read: string, bound = 'rows.length', pre = ''): string => '    group (keys: string[], raw: Dict): Dict[] {\n'
        + '        const byKey: Dict = {};\n'
        + '        for (let i = 0; i < keys.length; i++) {\n            const key = keys[i];\n            if (!(key in byKey)) {\n                byKey[key] = [];\n            }\n        }\n'
        + '        const result: Dict[] = [];\n'
        + '        const wanted = this.safeString (raw, \'k\');\n'
        + '        if ((wanted === undefined) || !(wanted in byKey)) {\n            return result;\n        }\n'
        + '        const rows = byKey[wanted];\n'
        + '        for (let j = 0; j < ' + bound + '; j++) {\n' + pre + '            result.push (this.parseRow (raw, ' + read + '));\n        }\n'
        + '        return result;\n    }\n';
    test ('a list slot row read inside a loop over its own length is the comma-ok slice (fails on the base printer)', () => {
        const out = print (grouped ('this.safeDict (rows, j)'));
        expect (out).toMatch (/var rows, _ = byKey\[\*?wanted\]\.\(\[\]any\)/);
        expect (out).toContain ('j < len(rows)');
        expect (out).not.toContain ('GetArrayLength(rows)');
    });
    test ('negative: a row read outside a loop over the list length keeps the box (missing index)', () => {
        const out = print (grouped ('this.safeDict (rows, j)', '10'));
        expect (out).toContain ('var rows any = byKey[');
    });
    test ('negative: a counter written in the loop body keeps the box (mutation)', () => {
        const out = print (grouped ('this.safeDict (rows, j)', 'rows.length', '            j = j + 1;\n'));
        expect (out).toContain ('GetArrayLength(rows)');
    });
    test ('negative: a list handed to another reader keeps the box (escape)', () => {
        const out = print (grouped ('this.extend (rows)'));
        expect (out).toContain ('GetArrayLength(rows)');
    });
    const branch = (pre = '', call = 'this.parseList (data)'): string => '    parseAny (text: string): Dict {\n        const data = this.parseJson (text);\n'
        + '        if (Array.isArray (data)) {\n' + pre + '            return ' + call + ';\n        }\n        return this.parseDict (data);\n    }\n';
    test ('an Array.isArray branch hands the asserted slice to a tabled []any slot (fails on the base printer)', () => {
        const out = print (branch ());
        expect (out).toContain ('if dataList, isArr := data.([]any); isArr {');
        expect (out).toContain ('this.ParseList(dataList)');
        expect (out).toContain ('this.ParseDict(data)');
    });
    test ('negative: an operand rebound inside the branch keeps the box (mutation)', () => {
        const out = print (branch ('            data = this.parseJson (text);\n').replace ('const data', 'let data'));
        expect (out).not.toContain ('dataList');
    });
    test ('negative: a hand-over in the else branch keeps the box (nil slice there)', () => {
        const src = branch ().replace ('        return this.parseDict (data);\n', '        else {\n            return this.parseList (data);\n        }\n').replace ('        }\n        else', '        } else');
        const out = print (src);
        expect (out).not.toContain ('dataList');
    });
    test ('negative: an untabled callee keeps the box (wrong kind)', () => {
        const out = print (branch ('', 'this.parseDict (data)'));
        expect (out).not.toContain ('dataList');
        expect (out).toContain ('if _, isArr := data.([]any); isArr {');
    });
    const flag = (guard = 'isArray', pre = ''): string => '    count (text: string): number {\n        let response = this.parseJson (text);\n'
        + '        const isArray = Array.isArray (response);\n        const other = (response === undefined);\n        let n = 0;\n' + pre
        + '        if (' + guard + ') {\n            const responseLength = response.length;\n            n = responseLength;\n        }\n        return n;\n    }\n';
    test ('a length under the Array.isArray flag reads the slice the flag asserted (fails on the base printer)', () => {
        const out = print (flag ());
        expect (out).toContain ('responseList, isArray := response.([]any)');
        expect (out).toContain ('var responseLength int = len(responseList)');
        expect (out).not.toContain ('GetArrayLength(response)');
    });
    test ('negative: a length under another guard keeps the helper (nil / wrong kind)', () => {
        const out = print (flag ('!other'));
        expect (out).toContain ('GetArrayLength(response)');
        expect (out).not.toContain ('responseList');
    });
    test ('negative: an operand written after the flag keeps the helper (mutation)', () => {
        const out = print (flag ('isArray', '        response = this.parseJson (text);\n'));
        expect (out).toContain ('GetArrayLength(response)');
        expect (out).not.toContain ('responseList');
    });
    const alias = (use = '', pre = ''): string => '    isListBody (text: string): boolean {\n        let params = this.parseJson (text);\n        let isArrayBody = false;\n'
        + '        if (Array.isArray (params)) {\n' + pre + '            const paramsList = params as any[];\n            const paramsListLength = paramsList.length;\n'
        + '            isArrayBody = paramsListLength > 0;\n' + use + '        }\n        return isArrayBody;\n    }\n';
    test ('a measured alias of the Array.isArray operand is the asserted slice (fails on the base printer)', () => {
        const out = print (alias ());
        expect (out).toContain ('if paramsRows, isArr := params.([]any); isArr {');
        expect (out).toContain ('var paramsList []any = paramsRows');
        expect (out).toContain ('var paramsListLength int = len(paramsList)');
    });
    test ('negative: an alias that escapes keeps the box (escape)', () => {
        const out = print (alias ('            this.extend (paramsList);\n'));
        expect (out).toContain ('var paramsList any = params');
    });
    test ('negative: an operand rebound in the branch keeps the box (mutation)', () => {
        const out = print (alias ('', '            params = this.parseJson (text);\n'));
        expect (out).not.toContain ('var paramsList []any');
    });
});
