import { Transpiler } from '../src/transpiler';
import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PARSER = { 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' };

describe ('h97c03 toArray of an unindexed filterByArray in an object return slot', () => {
    let root: string;
    let out: string;

    beforeAll (() => {
        root = fs.mkdtempSync (path.join (os.tmpdir (), 'h97c03-'));
        const base = path.join (root, 'ts', 'src', 'base', 'Exchange.ts');
        const venue = path.join (root, 'ts', 'src', 'a.ts');
        fs.mkdirSync (path.dirname (base), { recursive: true });
        fs.writeFileSync (base,
            'export class Exchange {\n'
            + '    toArray (a: any): any[] { return a; }\n'
            + '    filterByArray (objects: any, key: string, values: any = undefined, indexed = true): any { return objects; }\n'
            + '    filterOther (objects: any, key: string, values: any = undefined, indexed = true): any { return objects; }\n'
            + '}\n');
        fs.writeFileSync (venue,
            "import { Exchange } from './base/Exchange';\n"
            + 'export class A extends Exchange {\n'
            + "    listed (rows: any, v: any): any { return this.toArray (this.filterByArray (rows, 'type', v, false)); }\n"
            + "    asserted (rows: any, v: any): any { return this.toArray (this.filterByArray (rows, 'cast', v, false)) as string[]; }\n"
            + "    defaulted (rows: any, v: any): any { return this.toArray (this.filterByArray (rows, 'kind', v)); }\n"
            + "    indexedTrue (rows: any, v: any): any { return this.toArray (this.filterByArray (rows, 'side', v, true)); }\n"
            + "    indexedVar (rows: any, v: any, flag: boolean): any { return this.toArray (this.filterByArray (rows, 'flag', v, flag)); }\n"
            + "    nullRows (rows: any, v: any): any { return this.toArray (this.filterByArray (undefined, 'none', v, true)); }\n"
            + "    listReturn (rows: any, v: any): any[] { return this.toArray (this.filterByArray (rows, 'list', v, false)); }\n"
            + "    assigned (rows: any, v: any): any { const kept = this.toArray (this.filterByArray (rows, 'local', v, false)); kept.push (1); return kept; }\n"
            + "    otherHelper (rows: any, v: any): any { return this.toArray (this.filterOther (rows, 'other', v, false)); }\n"
            + '}\n');
        const t: any = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': PARSER } } as any);
        // the embedding build layer's retype of a method's printed return type
        const upstream = t.csharpTranspiler.printFunctionType.bind (t.csharpTranspiler);
        t.csharpTranspiler.printFunctionType = (n: any) => ((n?.name?.text === 'listReturn') ? 'List<object>' : upstream (n));
        t.setSharedProgram ([ venue ]);
        out = t.transpileCSharpByPath (venue).content;
        t.setSharedProgram ([]);
    });

    afterAll (() => {
        fs.rmSync (root, { recursive: true, force: true });
    });

    test ('the false literal in an object return prints the filter alone', () => {
        expect (out).toContain ('return this.filterByArray(rows, "type", v, false);');
    });
    test ('a type assertion on the call changes nothing', () => {
        expect (out).toContain ('this.filterByArray(rows, "cast", v, false)');
        expect (out).not.toContain ('this.toArray(this.filterByArray(rows, "cast"');
    });
    test ('the defaulted (indexed) form keeps toArray', () => {
        expect (out).toContain ('this.toArray(this.filterByArray(rows, "kind", v))');
    });
    test ('a true literal keeps toArray', () => {
        expect (out).toContain ('this.toArray(this.filterByArray(rows, "side", v, true))');
    });
    test ('a variable indexed flag keeps toArray', () => {
        expect (out).toContain ('this.toArray(this.filterByArray(rows, "flag", v, flag))');
    });
    test ('a null first argument with a true literal keeps toArray', () => {
        expect (out).toContain ('this.toArray(this.filterByArray(null, "none", v, true))');
    });
    test ('a list return slot keeps toArray', () => {
        expect (out).toContain ('this.toArray(this.filterByArray(rows, "list", v, false))');
    });
    test ('a mutated local keeps toArray', () => {
        expect (out).toContain ('this.toArray(this.filterByArray(rows, "local", v, false))');
    });
    test ('another helper keeps toArray', () => {
        expect (out).toContain ('this.toArray(this.filterOther(rows, "other", v, false))');
    });
});
