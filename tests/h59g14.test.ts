import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// nil tests and pointer compares the IsEqual helper answered exactly as the native Go operator does
describe ('h59g14: native equality on nil-exact operands', () => {
    const print = (body: string): string => {
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'asyncMethodSuffix': 'Async' } });
        installCcxtGoHooks (t.goTranspiler);
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h59g14-'));
        try {
            const dir = path.join (tmp, 'ts', 'src', 'base');
            fs.mkdirSync (dir, { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'Exchange.ts'), 'type Dict = { [key: string]: any };\ntype Int = number | undefined;\nclass Exchange {\n'
                + '    has: Dict = {};\n    accounts: any[];\n    markets: Dict | undefined;\n    options: Dict = {};\n    hostname: string | undefined = undefined;\n'
                + '    safeValue (d: any, k: any, dv: any = undefined): any { return d; }\n'
                + '    safeDict (d: any, k: any, dv: any = undefined): any { return d; }\n'
                + '    safeList (d: any, k: any, dv: any = undefined): any { return d; }\n'
                + '    safeInteger (d: any, k: any, dv: Int = undefined): Int { return dv; }\n'
                + '    keep (o: any): any { return o; }\n}\nexport default Exchange;\n');
            const file = path.join (tmp, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\ntype Dict = { [key: string]: any };\nclass x extends Exchange {\n'
                + '    run (container: any, q: any, source: Exchange) {\n' + body + '\n    }\n}\n');
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    test ('a base safeValue call tested against undefined (safeDict / safeList stay native)', () => {
        const out = print ('        if (this.safeValue (container, \'data\') !== undefined) {\n            return 1;\n        }\n'
            + '        if (this.safeDict (container, q) === undefined) {\n            return 2;\n        }\n'
            + '        if (this.safeList (container, \'rows\') === undefined) {\n            return 3;\n        }\n        return 0;');
        expect (out).toContain ('this.SafeValue(container, "data") != nil');
        expect (out).not.toContain ('IsEqual(');
    });
    test ('a has row and the accounts list tested against undefined', () => {
        const out = print ('        const key: string = \'x\' + \'y\';\n        const a = (key in this.has) && (this.has[key] !== undefined);\n'
            + '        if (this.accounts !== undefined) {\n            return this.accounts;\n        }\n'
            + '        if ((source.markets === undefined) || (source.markets === null)) {\n            return a;\n        }\n        return 0;');
        expect (out).toContain ('this.Has[key] != nil');
        expect (out).toContain ('this.Accounts != nil');
        // another exchange's field keeps the helper
        expect (out).toContain ('IsEqual(source.Markets, nil)');
    });
    test ('a GetValue read off a field container tested against undefined', () => {
        const out = print ('        if (source.options[q] !== undefined) {\n            return 1;\n        }\n'
            + '        if (container[\'spot\'] !== true) {\n            return 2;\n        }\n        return 0;');
        expect (out).toContain ('GetValue(source.Options, q) != nil');
        // a read off a plain box against a bool literal keeps the helper
        expect (out).toContain ('IsEqual(GetValue(container, "spot"), true)');
    });
    test ('two *int64 operands compare through their pointees', () => {
        const out = print ('        const marketId = this.safeInteger (q, \'id\');\n        if (this.safeInteger (container, \'marketId\') === marketId) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('this.SafeInteger(container, "marketId") != nil && marketId != nil && *this.SafeInteger(container, "marketId") == *marketId');
        expect (out).not.toContain ('IsEqual(');
    });
    test ('negative: a safeValue default that is not a literal keeps the helper', () => {
        const out = print ('        if (this.safeValue (container, \'data\', q) === undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('IsEqual(this.SafeValue(container, "data", q), nil)');
    });
    test ('negative: a plain any parameter keeps the helper (a caller may hand over a nil pointer)', () => {
        const out = print ('        if (q === undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('IsEqual(q, nil)');
    });
    test ('negative: a native map element may hold a nil pointer and keeps the helper', () => {
        const out = print ('        const row: Dict = { \'a\': q };\n        if (row[\'fee\'] === undefined) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('IsEqual(');
    });
    test ('negative: a GetValue read against a number or another box keeps the helper', () => {
        const out = print ('        if (container[\'n\'] === 1) {\n            return 1;\n        }\n        if (container[\'a\'] === q) {\n            return 2;\n        }\n        return 0;');
        expect (out).toContain ('IsEqual(GetValue(container, "n"), 1)');
        expect (out).toContain ('IsEqual(GetValue(container, "a"), q)');
    });
    test ('negative: an int64 pointer whose reader takes a call argument is not read twice', () => {
        const out = print ('        const marketId = this.safeInteger (q, \'id\');\n        if (this.safeInteger (this.keep (container), \'marketId\') === marketId) {\n            return 1;\n        }\n        return 0;');
        expect (out).toContain ('IsEqual(');
    });
});
