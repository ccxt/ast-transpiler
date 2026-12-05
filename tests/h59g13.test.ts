import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks, installCcxtGoLocalTypes } from '../src/transpiler';

// `.length` of a guarded cache field read directly (`this.orders.length`) and of a `this.unique (..)` local
describe ('h59g13 native lengths', () => {
    const BASE = [
        'export class ArrayCache { append (x: any) {} }',
        'export class ArrayCacheBySymbolById extends ArrayCache {}',
        'export class Exchange {',
        '    orders: ArrayCache | undefined = undefined;',
        '    options: Dict = {};',
        '    safeInteger (a, b, c?) { return 1; }',
        '    unique (a: any[]): any[] { return a; }',
        '    shuffle (a: any[]): any { return a; }',
        '    fetch (): Promise<any> { return undefined; }',
        '}',
        'type Dict = {[key: string]: any};',
        '',
    ].join ('\n');
    const HEADER = 'import { Exchange, ArrayCache, ArrayCacheBySymbolById } from \'../base/Exchange\';\ntype Dict = {[key: string]: any};\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h59g13-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'pro'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (src, 'pro', 'ex.ts'), HEADER + 'export class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            installCcxtGoLocalTypes (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'pro', 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const GUARD = '        if (this.orders === undefined) {\n            const limit = this.safeInteger (this.options, \'ordersLimit\', 1000);\n'
        + '            this.orders = new ArrayCacheBySymbolById (limit);\n        }\n';
    test ('a guarded cache field prints len(this.F.ToArray()) (fails on the base printer)', () => {
        const out = print ('    handle (client, message) {\n' + GUARD + '        const n = this.orders.length;\n        return n;\n    }\n');
        expect (out).toContain ('len(this.Orders.ToArray())');
        expect (out).not.toContain ('GetArrayLength(this.Orders)');
    });
    test ('negative: without the guard the field may be nil, the helper stays', () => {
        const out = print ('    handle (client, message) {\n        const n = this.orders.length;\n        return n;\n    }\n');
        expect (out).toContain ('GetArrayLength(this.Orders)');
    });
    test ('negative: an await between the guard and the read keeps the helper', () => {
        const out = print ('    async handle (client, message) {\n' + GUARD + '        await this.fetch ();\n        const n = this.orders.length;\n        return n;\n    }\n');
        expect (out).toContain ('GetArrayLength(this.Orders)');
    });
    test ('negative: a field reset after the guard keeps the helper', () => {
        const out = print ('    handle (client, message) {\n' + GUARD + '        this.orders = undefined;\n        const n = this.orders.length;\n        return n;\n    }\n');
        expect (out).toContain ('GetArrayLength(this.Orders)');
    });
    test ('negative: a read in a nested block is not proven by the outer guard', () => {
        const out = print ('    handle (client, message) {\n' + GUARD + '        if (message) {\n            const n = this.orders.length;\n            return n;\n        }\n        return 0;\n    }\n');
        expect (out).toContain ('GetArrayLength(this.Orders)');
    });
    test ('a this.unique local is a []any and its length is len (fails on the base printer)', () => {
        const out = print ('    f (xs: any[]) {\n        const u = (this.unique (xs));\n        const n = u.length;\n        return n;\n    }\n');
        expect (out).toContain ('var u []any = (this.Unique(xs))');
        expect (out).toContain ('len(u)');
        expect (out).not.toContain ('GetArrayLength(u)');
    });
    test ('negative: an untabled producer keeps the box and the helper', () => {
        const out = print ('    f (xs: any[]) {\n        const u = this.shuffle (xs);\n        const n = u.length;\n        return n;\n    }\n');
        expect (out).toContain ('GetArrayLength(u)');
    });
});
