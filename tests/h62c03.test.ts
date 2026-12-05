import { Transpiler } from '../src/transpiler';
import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PARSER = { 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' };

describe ('h62c03 an `as any` list local handed to a base list parameter', () => {
    let root: string;
    let out: string;

    beforeAll (() => {
        root = fs.mkdtempSync (path.join (os.tmpdir (), 'h62c03-'));
        const base = path.join (root, 'ts', 'src', 'base', 'Exchange.ts');
        const venue = path.join (root, 'ts', 'src', 'a.ts');
        fs.mkdirSync (path.dirname (base), { recursive: true });
        fs.writeFileSync (base,
            'export interface Trade { price: number; }\n'
            + 'export class Exchange {\n'
            + '    fetchThing (x: any): any { return x; }\n'
            + '    build (trades: Trade[], limit: number = 1): any[] { const out = []; for (let i = 0; i < trades.length; i++) { out.push (trades[i]); } return out; }\n'
            + '}\n');
        fs.writeFileSync (venue,
            "import { Exchange } from './base/Exchange';\n"
            + 'export class A extends Exchange {\n'
            + '    typed (x: any) { const trades = this.fetchThing (x); return this.build (trades as any, 2); }\n'
            + '    boxed (x: any) { const rows = this.fetchThing (x); return this.build (rows as any, 2); }\n'
            + '    keyed (x: any) { const book = this.fetchThing (x); return this.build (book as any, 2); }\n'
            + '    called (x: any) { return this.build (this.fetchThing (x) as any, 2); }\n'
            + '    param (trades: any) { return this.build (trades as any, 2); }\n'
            + '}\n');
        const t: any = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': PARSER } } as any);
        // the embedding build layer's record of the declared local types
        t.csharpTranspiler.csharpExpressionTypeResolver = (n: any) => ((n?.text === 'trades') ? 'List<object>' : ((n?.text === 'book') ? 'Dictionary<string, object>' : undefined));
        t.setSharedProgram ([ venue ]);
        out = t.transpileCSharpByPath (venue).content;
        t.setSharedProgram ([]);
    });

    afterAll (() => {
        fs.rmSync (root, { recursive: true, force: true });
    });

    test ('a local declared List<object> is passed bare', () => {
        expect (out).toContain ('return this.build(trades, 2);');
    });
    test ('an undeclared (object) local keeps the conversion', () => {
        expect (out).toContain ('this.build(this.toArray(((object)rows)), 2)');
    });
    test ('a dictionary local keeps the conversion', () => {
        expect (out).toContain ('this.build(this.toArray(((object)book)), 2)');
    });
    test ('a call result keeps the conversion', () => {
        expect (out).toContain ('this.build(this.toArray(((object)this.fetchThing(x))), 2)');
    });
    test ('a parameter keeps the conversion', () => {
        expect (out).toContain ('this.build(this.toArray(((object)trades)), 2)');
    });
});
