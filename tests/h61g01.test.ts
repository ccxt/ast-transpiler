import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// more decoded JSON documents for the bare element read, and a nil-guarded precision string pushed as a plain string
describe ('h61g01: JSON documents from decodeProtoMsg and safeDictN, guarded precision pushes', () => {
    const HEAD = 'type Dict = { [key: string]: any };\n'
        + 'class BaseExchange {\n'
        + '    safeString (o: any, k: any, d: string = undefined): string { return d; }\n'
        + '    safeDict (o: any, k: any, d: Dict = undefined): Dict { return d; }\n'
        + '    safeDictN (o: any, k: any[], d: Dict = undefined): Dict { return d; }\n'
        + '    safeList (o: any, k: any, d: any[] = undefined): any[] { return d; }\n'
        + '    extend (...args: any[]): Dict { return {}; }\n'
        + '    omit (o: any, ...keys: any[]): Dict { return {}; }\n'
        + '    decodeProtoMsg (o: any): Dict { return {}; }\n'
        + '    keep (o: any): Dict { return {}; }\n'
        + '    priceToPrecision (s: string, p: any): string | undefined { return undefined; }\n'
        + '    async request (...args: any[]): Promise<any> { return {}; }\n'
        + '    async privatePostQuery (): Promise<any> { return this.request (\'Query\', \'private\', \'POST\', {}); }\n'
        + '}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h61g01-'));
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
    const viaReader = (reader: string): string => '    f (raw: unknown) {\n        const doc = this.' + reader + ' (raw);\n        const all = this.safeList (doc, \'all\', []);\n' + LOOP;
    const viaDictN = (reader: string): string => '    f (doc: any) {\n        const inner = this.' + reader + ' (doc, [ \'a\', \'b\' ]);\n        const all = this.safeList (inner, \'all\', []);\n' + LOOP;
    test ('a list cut from a decodeProtoMsg document is bare', () => {
        const out = print (viaReader ('decodeProtoMsg'));
        expect (out).toContain ('append(out, all[i])');
        expect (out).not.toContain ('DerefScalar(all[i])');
    });
    test ('negative: a document from an unknown call keeps DerefScalar', () => {
        expect (print (viaReader ('keep'))).toContain ('DerefScalar(all[i])');
    });
    test ('a list cut from a safeDictN read of a parameter document is bare', () => {
        const out = print (viaDictN ('safeDictN'));
        expect (out).toContain ('append(out, all[i])');
        expect (out).not.toContain ('DerefScalar(all[i])');
    });
    test ('negative: a rebound decodeProtoMsg document keeps DerefScalar', () => {
        const out = print (viaReader ('decodeProtoMsg').replace ('const doc', 'let doc').replace ('        const all', '        doc = this.keep (raw);\n        const all'));
        expect (out).toContain ('DerefScalar(all[i])');
    });
    const PUSH = (guard: boolean): string => '    g (s: string, p: any) {\n        const price = this.priceToPrecision (s, p);\n        const row: any[] = [ 1 ];\n'
        + (guard ? '        if (price !== undefined) {\n            row.push (price);\n        }\n' : '        row.push (price);\n') + '        return row;\n    }\n';
    test ('a nil-guarded priceToPrecision result is pushed as a plain string', () => {
        expect (print (PUSH (true))).toContain ('row = append(row, *price)');
    });
    test ('negative: an unguarded priceToPrecision result is pushed as the pointer', () => {
        const out = print (PUSH (false));
        expect (out).not.toContain ('*price)');
        expect (out).toContain ('append(row, price)');
    });
    const EXTEND_CALLER = (extraVal: string): string => '    parseOrder (order: Dict) {\n        const omitted = this.omit (order, \'x\');\n        const all = this.safeList (omitted, \'trades\', []);\n' + LOOP
        + '    async fetchOrder (id: string) {\n        const response = await this.privatePostQuery ();\n        const result = this.safeDict (response, \'result\', {});\n        const item = result[id];\n        return this.parseOrder (this.extend ({ \'id\': ' + extraVal + ' }, item));\n    }\n';
    test ('a list cut from a parameter fed by this.extend of a decoded subdocument and plain scalar is bare', () => {
        const out = print (EXTEND_CALLER ('id'));
        expect (out).toContain ('append(out, all[i])');
        expect (out).not.toContain ('DerefScalar(all[i])');
    });
    test ('negative: this.extend carrying a nullable pointer value keeps DerefScalar', () => {
        const out = print (EXTEND_CALLER ('this.safeString (result, \'id\')'));
        expect (out).toContain ('DerefScalar(all[i])');
    });
});
