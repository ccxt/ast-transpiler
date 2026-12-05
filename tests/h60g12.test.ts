import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// nil tests of `any` locals whose every write is a plain interface value print the native Go operator
describe ('h60g12: native nil test on plain-valued any locals', () => {
    const print = (body: string, extra = ''): string => {
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'asyncMethodSuffix': 'Async' } });
        installCcxtGoHooks (t.goTranspiler);
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h60g12-'));
        try {
            const dir = path.join (tmp, 'ts', 'src', 'base');
            fs.mkdirSync (dir, { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'Exchange.ts'), 'type Dict = { [key: string]: any };\ntype Str = string | undefined;\nclass Exchange {\n'
                + '    markets: Dict | undefined;\n    token: string = \'\';\n'
                + '    safeValue (d: any, k: any, dv: any = undefined): any { return d; }\n'
                + '    safeDict (d: any, k: any, dv: any = undefined): any { return d; }\n'
                + '    safeList (d: any, k: any, dv: any = undefined): any { return d; }\n'
                + '    safeString (d: any, k: any, dv: Str = undefined): Str { return dv; }\n'
                + '    extend (...args: any[]): any { return args[0]; }\n}\nexport default Exchange;\n');
            const file = path.join (tmp, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\ntype Dict = { [key: string]: any };\ntype Str = string | undefined;\nclass x extends Exchange {\n'
                + '    handleA (c: any, m: any) {\n        return 1;\n    }\n    handleB (c: any, m: any) {\n        return 2;\n    }\n'
                + '    fresh (fee: any) {\n        const result: Dict = this.extend ({}, fee);\n        return result;\n    }\n'
                + '    boxed (fee: any) {\n        return this.safeString (fee, \'a\');\n    }\n'
                + extra
                + '    run (container: any, q: any, source: Exchange) {\n' + body + '\n    }\n}\n');
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    test ('a handler picked from a const table, a safeValue read or a method reference', () => {
        const out = print ('        const methods: Dict = {\n            \'a\': this.handleA,\n            \'b\': this.handleB,\n        };\n'
            + '        let method: any = undefined;\n        method = this.safeValue (methods, q);\n        if (method === undefined) {\n            method = methods[\'a\'];\n        }\n'
            + '        if (q === 1) {\n            method = this.handleB;\n        }\n        if (method !== undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('if method == nil {');
        expect (out).toContain ('if method != nil {');
        expect (out).not.toContain ('IsEqual(method');
    });
    test ('writes from an own method that answers a fresh map, a list literal and undefined', () => {
        const out = print ('        let fee = this.safeDict (container, \'fee\');\n        if (q === 1) {\n            fee = this.fresh (fee);\n        } else if (q === 2) {\n            fee = undefined;\n        }\n'
            + '        if (fee === undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('if fee == nil {');
        expect (out).not.toContain ('IsEqual(fee');
    });
    test ('a string concatenation and a copy taken under its own nil guard', () => {
        const out = print ('        const authorization = this.safeString (container, \'Authorization\');\n        let auth: Str = undefined;\n'
            + '        if (authorization !== undefined) {\n            auth = authorization;\n        } else if (q === 1) {\n            auth = \'Bearer \' + this.token;\n        }\n'
            + '        if (auth !== undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('if auth != nil {');
        expect (out).not.toContain ('IsEqual(auth');
    });
    test ('a literal-defaulted parameter that is never written', () => {
        const out = print ('        return 0;', '    pick (bidask: any, thirdKey: any = 2) {\n        if (thirdKey !== undefined) {\n            return 1;\n        }\n        return 0;\n    }\n');
        expect (out).toContain ('if thirdKey != nil {');
    });
    test ('a DerefScalar list element read tested against undefined', () => {
        const out = print ('        const row: any[] = [ q, container ];\n        const result: any[] = [];\n        for (let i = 0; i < row.length; i++) {\n'
            + '            if (row[i] !== undefined) {\n                result.push (row[i]);\n            }\n        }\n        return result;');
        expect (out).toContain ('if DerefScalar(row[i]) != nil {');
        expect (out).not.toContain ('IsEqual(DerefScalar(');
    });
    test ('negative: a write from a pointer-returning own method keeps the helper', () => {
        const out = print ('        let fee: any = this.safeDict (container, \'fee\');\n        if (q === 1) {\n            fee = this.boxed (container);\n        }\n        if (fee === undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('IsEqual(fee, nil)');
    });
    test ('negative: a copy of a pointer local outside its nil guard keeps the helper', () => {
        const out = print ('        const authorization = this.safeString (container, \'Authorization\');\n        let auth: any = this.safeDict (container, \'a\');\n'
            + '        if (q === 1) {\n            auth = authorization;\n        }\n        if (auth !== undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('IsEqual(auth, nil)');
    });
    test ('a copy of a parameter taken under its own nil guard', () => {
        const out = print ('        let value: any = undefined;\n        if (q !== undefined) {\n            value = q;\n        }\n        if (value !== undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('if value != nil {');
    });
    test ('negative: an unguarded copy of a plain parameter keeps the helper (the caller may hand over a nil pointer)', () => {
        const out = print ('        let value: any = undefined;\n        if (container !== undefined) {\n            value = q;\n        }\n        if (value !== undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('IsEqual(value, nil)');
    });
    test ('negative: a table the method also writes keeps the helper', () => {
        const out = print ('        const methods: Dict = {\n            \'a\': this.handleA,\n        };\n        methods[\'b\'] = q;\n'
            + '        let method: any = undefined;\n        method = methods[\'b\'];\n        if (method !== undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('IsEqual(method, nil)');
    });
    test ('negative: a parameter without a default, and a written defaulted parameter, keep the helper', () => {
        const out = print ('        if (q === undefined) {\n            return 1;\n        }\n        return 0;',
            '    pick (bidask: any, thirdKey: any = 2) {\n        thirdKey = this.safeString (bidask, \'k\');\n        if (thirdKey !== undefined) {\n            return 1;\n        }\n        return 0;\n    }\n');
        expect (out).toContain ('IsEqual(q, nil)');
        expect (out).toContain ('IsEqual(thirdKey, nil)');
    });
});
