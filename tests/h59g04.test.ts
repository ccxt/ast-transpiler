import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// a chunk cut from a []string list and handed to a `string[]` parameter stays a []string, so the callee joins it natively
describe ('h59g04: string-list chunks and defaulted safeString pushes', () => {
    const HEAD = 'type Dict = { [key: string]: any };\nclass BaseExchange {\n'
        + '    safeString (o: any, k: any, d: string = undefined): string { return d; }\n'
        + '    arraySlice (a: any, first: any, second: any = undefined): any[] { return a; }\n'
        + '    parseToInt (n: any): number { return n; }\n'
        + '    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h59g04-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\ntype Dict = { [key: string]: any };\nexport default class x extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const CALLEE = '    best (hashes: string[]): string {\n        return hashes.join (\',\');\n    }\n';
    const caller = (push: string, cut: string, tail = ''): string => '    f (rows: Dict[], n: number): string {\n'
        + '        const order: string[] = [];\n'
        + '        for (let i = 0; i < rows.length; i++) {\n' + push + '        }\n'
        + '        const start = this.parseToInt (n);\n        const end = start + 2;\n'
        + '        const chunk = ' + cut + ';\n' + tail
        + '        return this.best (chunk);\n    }\n';
    const PUSH = '            const hash = this.safeString (rows[i], \'h\', \'\');\n            order.push (hash);\n';
    test ('a const literal-defaulted safeString local pushed onto a string[] keeps it a []string', () => {
        const out = print (caller (PUSH, 'this.arraySlice (order, start, end)') + CALLEE);
        expect (out).toContain ('var order []string = []string{}');
        expect (out).toContain ('order = append(order, *hash)');
    });
    test ('the chunk is a fresh []string copy of the window handed to a []string parameter', () => {
        const out = print (caller (PUSH, 'this.arraySlice (order, start, end)') + CALLEE);
        expect (out).toContain ('var chunk []string = append([]string{}, order[start:end]...)');
        expect (out).not.toContain ('this.ArraySlice(order');
        // the typed parameter is what lets the ccxt build pass lower the callee's join to strings.Join
        expect (out).toContain ('Best(hashes []string)');
        expect (out).toContain ('this.Best(chunk)');
    });
    test ('negative: a safeString local with no default may be nil, so the list stays boxed', () => {
        const out = print (caller (PUSH.replace (', \'\')', ')'), 'this.arraySlice (order, start, end)') + CALLEE);
        expect (out).not.toContain ('var order []string');
        expect (out).not.toContain ('append(order, *hash)');
        expect (out).toContain ('this.ArraySlice(order, start, end)');
    });
    test ('negative: a rebindable (let) safeString local keeps the box', () => {
        const out = print (caller (PUSH.replace ('const hash', 'let hash'), 'this.arraySlice (order, start, end)') + CALLEE);
        expect (out).not.toContain ('append(order, *hash)');
    });
    test ('negative: a chunk that escapes into a dict keeps ArraySlice', () => {
        const out = print (caller (PUSH, 'this.arraySlice (order, start, end)', '        rows[0][\'raw\'] = chunk;\n') + CALLEE);
        expect (out).not.toContain ('var chunk []string');
        expect (out).toContain ('this.ArraySlice(order, start, end)');
    });
    test ('negative: a chunk of a boxed list, or one handed to an untyped parameter, keeps ArraySlice', () => {
        const boxed = print (caller ('            order.push (this.keep (rows[i]));\n', 'this.arraySlice (order, start, end)') + CALLEE);
        expect (boxed).not.toContain ('var chunk []string');
        const untyped = print (caller (PUSH, 'this.arraySlice (order, start, end)') + CALLEE.replace ('hashes: string[]', 'hashes: any'));
        expect (untyped).not.toContain ('var chunk []string');
        expect (untyped).toContain ('this.ArraySlice(order, start, end)');
    });
    test ('negative: an open-ended or non-integer cut keeps ArraySlice', () => {
        const open = print (caller (PUSH, 'this.arraySlice (order, start)') + CALLEE);
        expect (open).not.toContain ('var chunk []string = append(');
        const boxedBound = print (caller (PUSH, 'this.arraySlice (order, start, this.keep (n))') + CALLEE);
        expect (boxedBound).not.toContain ('var chunk []string = append(');
    });
});
