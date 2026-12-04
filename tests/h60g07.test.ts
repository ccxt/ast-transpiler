import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h60g07: `key in box` on an any box', () => {
    const BASE = [
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeString (a, b, c?): string { return \'\'; }',
        '    other (a): any { return a; }',
        '    omit (a, b): any { return a; }',
        '}',
        '',
    ].join ('\n');
    const print = (body: string, dir = ''): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h60g07-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'test'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
            const up = (dir === '') ? './' : '../';
            fs.writeFileSync (path.join (src, dir, 'ex.ts'), 'import Exchange from \'' + up + 'base/Exchange.js\';\ntype Dict = {[key: string]: any};\ntype Str = string | undefined;\nexport class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, dir, 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const LITERAL = '    parseIt (trade: any) {\n        if (\'fee\' in trade) {\n            return 1;\n        }\n        return 2;\n    }\n';
    test ('a literal key on an any parameter reads the comma-ok map view', () => {
        const out = print (LITERAL);
        expect (out).toContain ('has1Map, _ := trade.(map[string]any)\n');
        expect (out).toContain ('_, has1 := has1Map["fee"]\n');
        expect (out).toContain ('if has1 {');
        expect (out).not.toContain ('InOp(');
    });
    test ('a negated read inside a conjunction and a bool local', () => {
        const out = print ('    parseIt (response: any, flag: boolean) {\n        const known = (\'a\' in response);\n        if (!(\'data\' in response) && !flag) {\n            return 1;\n        }\n        return known;\n    }\n');
        expect (out).toContain ('has1Map, _ := response.(map[string]any)\n');
        expect (out).toMatch (/var known bool = \(?has1\)?/);
        expect (out).toContain ('has2Map, _ := response.(map[string]any)\n');
        expect (out).toMatch (/if !\(?has2\)? && /);
        expect (out).not.toContain ('InOp(');
    });
    test ('the reads of one else-if chain share one view of the box', () => {
        const out = print ('    calculateRateLimiterCost (api: any, method: any, path: any, params: any, config: Dict = {}) {\n        if ((\'a\' in config) && !(\'b\' in params)) {\n            return 1;\n        } else if ((\'c\' in config) && (\'d\' in params)) {\n            return 2;\n        }\n        return 3;\n    }\n');
        expect (out.split ('params.(map[string]any)').length).toBe (2);
                expect (out).toMatch (/_, has\d := has\dMap\["d"\]\n/);
        expect (out).not.toContain ('InOp(');
    });
    test ('a nullable string key reads under its nil test: a nil key is absent', () => {
        const out = print ('    parseIt (box: any, row: any) {\n        const key = this.safeString (row, \'k\');\n        if (key in box) {\n            return 1;\n        }\n        return 2;\n    }\n');
        if (out.includes ('var key *string')) {
            expect (out).toContain ('has1Map, _ := box.(map[string]any)\n');
            expect (out).toContain ('var has1 bool\n');
            expect (out).toMatch (/if key != nil \{\n\s*_, has1 = has1Map\[\*key\]\n/);
            expect (out).not.toContain ('InOp(');
        } else {
            expect (out).not.toContain ('[*key]');
        }
    });
    test ('an untyped key keeps the helper: it may hold a string pointer', () => {
        const out = print ('    parseIt (box: any, key: any) {\n        if (key in box) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('InOp(box, key)');
        expect (out).not.toContain ('.(map[string]any)');
    });
    test ('a local declared as a map is never asserted', () => {
        const out = print ('    m (a: any) {\n        const d: Dict = {};\n        d[\'x\'] = a;\n        if (\'x\' in d) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).not.toContain ('.(map[string]any)');
        expect (out).not.toContain ('InOp(');
    });
    test ('a field receiver and a call receiver keep their emission', () => {
        const out = print ('    m (a: any) {\n        if (\'x\' in this.other (a)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('InOp(this.Other(a), "x")');
    });
    test ('an unproven parameter keeps the helper: a caller may hand it a cache or a book', () => {
        const out = print ('    m (box: any) {\n        if (\'x\' in box) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('InOp(box, "x")');
        expect (out).not.toContain ('.(map[string]any)');
    });
    test ('a local written from a field or rebound from an unknown producer keeps the helper', () => {
        const out = print ('    parseIt (row: any) {\n        const book = this.other (row);\n        let view = row;\n        view = this.other (view);\n        if ((\'x\' in book) || (\'y\' in view)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('InOp(book, "x")');
        expect (out).toContain ('InOp(view, "y")');
        expect (out).not.toContain ('.(map[string]any)');
    });
    test ('an omit copy of the row and an element of a local container are plain data', () => {
        const out = print ('    parseIt (row: any) {\n        const rest = this.omit (row, \'a\');\n        const rows = [];\n        rows.push (rest);\n        const first = rows[0];\n        if (\'x\' in rest) {\n            return 1;\n        }\n        if (\'y\' in first) {\n            return 3;\n        }\n        return 2;\n    }\n');
        expect (out).toMatch (/has1Map, _ := rest\.\(map\[string\]any\)\n/);
        expect (out).not.toContain ('InOp(rest');
    });
    test ('a method that names a local `string` keeps the helper', () => {
        const out = print ('    parseIt (row: any, string: any) {\n        if (\'x\' in row) {\n            return string;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('InOp(row, "x")');
    });
    test ('a test source emits native comma-ok map membership without InOp', () => {
        const out = print (LITERAL, 'test');
        expect (out).toContain ('if inDict, ok := trade.(map[string]any); ok {');
        expect (out).toContain ('_, hasIn = inDict["fee"]');
        expect (out).toContain ('if hasIn {');
        expect (out).not.toContain ('InOp(');
    });
});
