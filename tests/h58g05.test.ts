import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// an element read handed only to readers that dereference at entry, or cut from a list of Go strings, needs no DerefScalar
describe ('h58g05: element reads with deref-at-entry consumers print bare', () => {
    const HEAD = 'type Dict = { [key: string]: any };\nclass BaseExchange {\n'
        + '    safeString (o: any, k: any, d: string = undefined): string { return d; }\n'
        + '    safeNumber (o: any, k: any, d: number = undefined): number { return d; }\n'
        + '    safeList (o: any, k: any, d: any[] = undefined): any[] { return d; }\n'
        + '    arraySlice (a: any, first: any, second: any = undefined): any[] { return a; }\n'
        + '    rlpEncodeBytes (hex: string): string { return hex; }\n'
        + '    peek (o: any): string { return this.safeString (o, \'a\'); }\n'
        + '    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const print = (body: string, other: string | undefined = undefined): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h58g05-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\ntype Dict = { [key: string]: any };\nexport default class x extends Exchange {\n' + body + '}\n');
            if (other !== undefined) {
                fs.writeFileSync (path.join (dir, 'ts', 'src', 'y.ts'), 'import x from \'./x.js\';\nexport default class y extends x {\n' + other + '}\n');
            }
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const LOOP = '    f (doc: any) {\n        const holder = this.keep (doc);\n        const rows = this.safeList (holder, \'rows\', []);\n        const out = [];\n        for (let i = 0; i < rows.length; i++) {\n            out.push (this.one (rows[i], \'p\'));\n        }\n        return out;\n    }\n';
    const READER = '    one (row: any, key: string) {\n        return this.safeString (row, key);\n    }\n';
    test ('an element handed to a parameter read only through safe readers is bare', () => {
        const out = print (LOOP + READER);
        expect (out).toContain ('this.One(rows[i], "p")');
        expect (out).not.toContain ('DerefScalar(rows[i])');
    });
    test ('the proof follows one more call hop', () => {
        const out = print (LOOP + '    one (row: any, key: string) {\n        return this.two (row);\n    }\n    two (row: any) {\n        return this.safeNumber (row, 0);\n    }\n');
        expect (out).toContain ('this.One(rows[i], "p")');
    });
    test ('a const element local read by Array.isArray and safe readers is bare', () => {
        const out = print ('    f (doc: any) {\n        const holder = this.keep (doc);\n        const rows = this.safeList (holder, \'rows\', []);\n        for (let i = 0; i < rows.length; i++) {\n            const row = rows[i];\n            if (Array.isArray (row)) {\n                this.keep (this.safeNumber (row, 0));\n            } else {\n                this.keep (this.safeNumber (row, \'p\'));\n            }\n        }\n    }\n');
        expect (out).toContain ('= rows[i]');
        expect (out).not.toContain ('DerefScalar(rows[i])');
    });
    test ('a literal list of plain string calls and string locals reads its element bare', () => {
        const out = print ('    f () {\n        const tail: string = \'c0\';\n        const fields = [ this.rlpEncodeBytes (\'00\'), tail ];\n        const out = [];\n        for (let i = 0; i < fields.length; i++) {\n            out.push (fields[i]);\n        }\n        return out;\n    }\n');
        expect (out).toContain ('append(out, fields[i])');
    });
    test ('negative: a list pushed into after the loop keeps DerefScalar', () => {
        const out = print ('    f (doc: any) {\n        const holder = this.keep (doc);\n        const rows = this.safeList (holder, \'rows\', []);\n        const out = [];\n        for (let i = 0; i < rows.length; i++) {\n            out.push (this.one (rows[i], \'p\'));\n        }\n        rows.push (this.safeString (doc, \'s\'));\n        return out;\n    }\n' + READER);
        expect (out).not.toContain ('this.One(rows[i], "p")');
    });
    test ('negative: a base-class method keeps DerefScalar', () => {
        const out = print (LOOP.replace ('this.one (rows[i], \'p\')', 'this.peek (rows[i])'));
        expect (out).toContain ('this.Peek(DerefScalar(rows[i]))');
    });
    test ('negative: a parameter stored into a dictionary keeps DerefScalar', () => {
        const out = print (LOOP + '    one (row: any, key: string) {\n        const kept: Dict = { \'info\': row };\n        return this.keep (kept);\n    }\n');
        expect (out).toContain ('this.One(DerefScalar(rows[i]), "p")');
    });
    test ('negative: a returned parameter keeps DerefScalar', () => {
        const out = print (LOOP + '    one (row: any, key: string) {\n        this.safeString (row, key);\n        return row;\n    }\n');
        expect (out).toContain ('this.One(DerefScalar(rows[i]), "p")');
    });
    test ('negative: a reassigned parameter keeps DerefScalar', () => {
        const out = print (LOOP + '    one (row: any, key: string) {\n        row = this.keep (row);\n        return this.safeString (row, key);\n    }\n');
        expect (out).toContain ('this.One(DerefScalar(rows[i]), "p")');
    });
    test ('negative: a method a deriving file redeclares keeps DerefScalar', () => {
        const out = print (LOOP + READER, '    one (row: any, key: string) {\n        return row;\n    }\n');
        expect (out).toContain ('this.One(DerefScalar(rows[i]), "p")');
    });
    test ('negative: an element local compared or stored keeps DerefScalar', () => {
        const out = print ('    f (doc: any) {\n        const holder = this.keep (doc);\n        const rows = this.safeList (holder, \'rows\', []);\n        const out = [];\n        for (let i = 0; i < rows.length; i++) {\n            const row = rows[i];\n            this.safeString (row, \'a\');\n            out.push (row);\n        }\n        return out;\n    }\n');
        expect (out).toContain ('DerefScalar(rows[i])');
    });
    test ('negative: a literal list holding a pointer-returning reader keeps DerefScalar', () => {
        const out = print ('    f (a: any) {\n        const fields = [ this.rlpEncodeBytes (\'00\'), this.safeString (a, \'k\') ];\n        const out = [];\n        for (let i = 0; i < fields.length; i++) {\n            out.push (fields[i]);\n        }\n        return out;\n    }\n');
        expect (out).toContain ('DerefScalar(fields[i])');
    });
    test ('negative: an arraySlice of an untyped list keeps DerefScalar', () => {
        const out = print ('    f (ids: any, n: number) {\n        const chunk = this.arraySlice (ids, 0, n);\n        const out = [];\n        for (let i = 0; i < chunk.length; i++) {\n            out.push ({ \'id\': chunk[i] });\n        }\n        return out;\n    }\n');
        expect (out).not.toContain ('"id": chunk[i]');
    });
});
