import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// an element of a list that can only hold decoded JSON values is read bare (no DerefScalar)
describe ('h60g05: element reads of JSON value lists print bare', () => {
    const HEAD = 'type Dict = { [key: string]: any };\n'
        + 'class BaseExchange {\n'
        + '    safeString (o: any, k: any, d: string = undefined): string { return d; }\n'
        + '    safeValue (o: any, k: any, d: any = undefined): any { return d; }\n'
        + '    safeList (o: any, k: any, d: any[] = undefined): any[] { return d; }\n'
        + '    arrayConcat (a: any[], b: any[]): any[] { return a; }\n'
        + '    keep (o: any): any { return o; }\n'
        + '}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h60g05-'));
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
    const LOOP = '        const out = [];\n        for (let i = 0; i < all.length; i++) {\n            out.push (all[i]);\n        }\n        return out;\n    }\n';
    const nested = (inner: string, extra = ''): string => '    f (doc: any) {\n' + inner + '        const all = this.safeList (inner, \'all\', []);\n' + extra + LOOP;
    const INNER = '        const inner = this.safeValue (doc, \'reason\', {});\n';
    test ('a list cut from a keyed read of a parameter document is bare', () => {
        const out = print (nested (INNER));
        expect (out).toContain ('append(out, all[i])');
        expect (out).not.toContain ('DerefScalar(all[i])');
    });
    test ('a list joined only from such lists is bare', () => {
        const out = print ('    f (doc: any) {\n' + INNER + '        const part = this.safeList (inner, \'all\', []);\n        let all = [];\n        all = this.arrayConcat (all, part);\n' + LOOP);
        expect (out).toContain ('append(out, all[i])');
        expect (out).not.toContain ('DerefScalar(all[i])');
    });
    const callee = '    g (rows: any[]) {\n        const out = [];\n        for (let i = 0; i < rows.length; i++) {\n            const row = rows[i];\n            out.push (row);\n        }\n        return out;\n    }\n';
    const caller = (arg: string, extra = ''): string => '    f (doc: any) {\n' + INNER + '        const all = this.safeList (inner, \'all\', []);\n' + extra + '        return this.g (' + arg + ');\n    }\n';
    test ('an any[] parameter fed only JSON lists by its callers is bare', () => {
        const out = print (callee + caller ('all'));
        expect (out).toContain ('any = rows[i]');
        expect (out).not.toContain ('DerefScalar(rows[i])');
    });
    test ('negative: a string pointer pushed into the list keeps DerefScalar', () => {
        const out = print (nested (INNER, '        all.push (this.safeString (doc, \'x\'));\n'));
        expect (out).not.toContain ('append(out, all[i])');
    });
    test ('negative: an element store into the list keeps DerefScalar', () => {
        const out = print (nested (INNER, '        all[0] = this.safeString (doc, \'x\');\n'));
        expect (out).not.toContain ('append(out, all[i])');
    });
    test ('negative: a container from an unknown call keeps DerefScalar', () => {
        const out = print (nested ('        const inner = this.keep (doc);\n'));
        expect (out).toContain ('DerefScalar(all[i])');
    });
    test ('negative: a rebound container keeps DerefScalar', () => {
        const out = print (nested ('        let inner = this.safeValue (doc, \'reason\', {});\n        inner = this.keep (doc);\n'));
        expect (out).toContain ('DerefScalar(all[i])');
    });
    test ('negative: a caller handing a literal of string pointers keeps DerefScalar', () => {
        const out = print (callee + caller ('all') + '    h (doc: any) {\n        return this.g ([ this.safeString (doc, \'a\') ]);\n    }\n');
        expect (out).toContain ('DerefScalar(rows[i])');
    });
    test ('negative: a method also passed by reference keeps DerefScalar', () => {
        const out = print (callee + caller ('all') + '    h (doc: any) {\n        return this.keep (this.g);\n    }\n');
        expect (out).toContain ('DerefScalar(rows[i])');
    });
    test ('negative: a callee that stores into its parameter keeps DerefScalar', () => {
        const out = print (callee.replace ('        const out = [];\n', '        const out = [];\n        rows[0] = this.safeString (out, 0);\n') + caller ('all'));
        expect (out).not.toContain ('any = rows[i]\n');
    });
});
describe ('h60g05: an aliased or escaping list keeps DerefScalar', () => {
    const HEAD = 'class BaseExchange {\n'
        + '    safeString (o: any, k: any, d: string = undefined): string { return d; }\n'
        + '    safeList (o: any, k: any, d: any[] = undefined): any[] { return d; }\n'
        + '    keep (o: any): any { return o; }\n'
        + '}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h60g05-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\nexport default class x extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const body = (extra: string): string => '    f (doc: any) {\n        const all = this.safeList (doc, \'all\', []);\n' + extra
        + '        const out = [];\n        for (let i = 0; i < all.length; i++) {\n            out.push (all[i]);\n        }\n        return out;\n    }\n';
    test ('the plain shape is bare', () => {
        expect (print (body (''))).toContain ('append(out, all[i])');
    });
    test ('negative: a list handed to an unknown method keeps DerefScalar', () => {
        expect (print (body ('        this.keep (all);\n'))).not.toContain ('append(out, all[i])');
    });
    test ('negative: a list aliased by another local keeps DerefScalar', () => {
        expect (print (body ('        const other = all;\n        other[0] = this.safeString (doc, \'x\');\n'))).not.toContain ('append(out, all[i])');
    });
});
