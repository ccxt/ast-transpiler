import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// a const local reading one literal slot of a venue [Str, Dict] pair call binds that result directly
describe ('h61g14: literal slot reads of a venue pair call', () => {
    const HEAD = 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\nclass BaseExchange {\n'
        + '    walletAddress: string = \'\';\n    id: string = \'\';\n'
        + '    handleOptionStringAndParams (params: object, methodName: string, optionName: string, defaultValue: Str = undefined): [Str, Dict] { return [ defaultValue, params ]; }\n'
        + '    safeDict (o: any, k: any, d: Dict = undefined): Dict { return o; }\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n'
        + '    safeList (o: any, k: any, d: any = undefined): any { return o; }\n'
        + '    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h61g14-'));
        const cwd = process.cwd ();
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\nimport type { Dict, Str } from \'./base/Exchange.js\';\nclass x extends Exchange {\n' + body + '}\n');
            process.chdir (dir);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const HANDLE = '    handlePublicAddress (methodName: string, params: Dict): [Str, Dict] {\n'
        + '        const [ user, rest ] = this.handleOptionStringAndParams (params, methodName, \'user\');\n'
        + '        if (user !== undefined) {\n            return [ user, rest ];\n        }\n        return [ this.walletAddress, rest ];\n    }\n';
    const CALLER = '    async fetchA (params = {}) {\n        const [ u, p ] = this.handlePublicAddress (\'fetchA\', params);\n        return this.keep ([ u, p ]);\n    }\n';
    const SLOTS = '    async fetchB (params = {}) {\n        const u = this.safeString (this.handlePublicAddress (\'fetchB\', params), 0);\n'
        + '        const p: Dict = this.safeDict (this.handlePublicAddress (\'fetchB\', params), 1, {});\n        return this.keep ([ u, p ]);\n    }\n';
    test ('slot reads keep the method a typed pair and bind its results (fails on the base printer)', () => {
        const out = print (HANDLE + CALLER + SLOTS);
        expect (out).toContain ('HandlePublicAddress(methodName string, params map[string]any) (*string, map[string]any)');
        expect (out).toContain ('u, p := this.HandlePublicAddress("fetchA", params)');
        expect (out).toContain ('var u *string = nil\n');
        expect (out).toContain ('u, _ = this.HandlePublicAddress("fetchB", params)');
        expect (out).toContain ('var p map[string]any = nil\n');
        expect (out).toContain ('_, p = this.HandlePublicAddress("fetchB", params)');
        expect (out).toContain ('if p == nil {\n');
        expect (out).not.toContain ('SafeStringPtr(');
        expect (out).not.toContain ('MapTyped(');
        expect (out).not.toContain ('TupleSlice(');
    });
    test ('negative: a slot read without the {} default (nil stays nil) keeps the tuple', () => {
        const out = print (HANDLE + CALLER + SLOTS.replace (', 1, {})', ', 1)'));
        expect (out).toContain ('HandlePublicAddress(methodName string, params map[string]any) any {');
        expect (out).not.toContain ('_, p = ');
    });
    test ('negative: a wrong-kind read (safeList of slot 1) keeps the tuple', () => {
        const out = print (HANDLE + CALLER + SLOTS.replace ('this.safeDict (this.handlePublicAddress (\'fetchB\', params), 1, {})', 'this.safeList (this.handlePublicAddress (\'fetchB\', params), 1, {})'));
        expect (out).toContain ('params map[string]any) any {');
        expect (out).not.toContain ('_, p = ');
    });
    test ('negative: a non-literal slot index keeps the tuple', () => {
        const out = print (HANDLE + CALLER + SLOTS.replace ('params), 0);', 'params), this.id);'));
        expect (out).toContain ('params map[string]any) any {');
        expect (out).not.toContain ('u, _ = ');
    });
    test ('negative: the tuple escaping whole (returned) keeps the tuple', () => {
        const out = print (HANDLE + CALLER + SLOTS + '    fetchC (params: Dict) {\n        return this.handlePublicAddress (\'fetchC\', params);\n    }\n');
        expect (out).toContain ('HandlePublicAddress(methodName string, params any) any {');
        expect (out).not.toContain ('u, _ = ');
    });
});

// `if (Array.isArray (x)) { xs = x; }` reads the []any the comma-ok head asserted
describe ('h61g14: Array.isArray guarded list copies', () => {
    const BASE = 'export default class BaseExchange {\n    safeValue (a, b, c?): any { return undefined; }\n    safeList (a, b, c?): any { return undefined; }\n    other (a): any { return a; }\n}\n';
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h61g14b-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), ABSTRACT);
            fs.writeFileSync (path.join (src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\ntype Dict = {[key: string]: any};\nexport class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const HEAD = '    async m (a: any) {\n        const response = await this.publicGetA (a);\n        let rows: Dict[] = [];\n';
    const TAIL = '        return rows.length;\n    }\n';
    test ('the guarded copy takes the asserted list (fails on the base printer)', () => {
        const out = print (HEAD + '        if (Array.isArray (response)) {\n            rows = response;\n        }\n' + TAIL);
        expect (out).toContain ('if responseList, isArr := response.([]any); isArr {');
        expect (out).toContain ('rows = responseList\n');
        expect (out).not.toContain ('ArrayTyped(');
    });
    test ('a ternary head binds the list too', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        const rows: Dict[] = Array.isArray (response) ? response : this.safeList (response, \'data\', []);\n' + TAIL);
        expect (out).toContain ('if responseList, isArr := response.([]any); isArr {');
        expect (out).toContain ('rows = responseList\n');
        expect (out).not.toContain ('ArrayTyped(response)');
    });
    test ('nil and wrong kinds fail the assertion: the empty default stays', () => {
        const out = print (HEAD + '        if (Array.isArray (response)) {\n            rows = response;\n        }\n' + TAIL);
        expect (out).toContain ('var rows []any = []any{}');
        expect (out).not.toContain ('rows = response\n');
    });
    test ('negative: the box rebound inside the branch keeps the wrap', () => {
        const out = print (HEAD + '        let box = response;\n        if (Array.isArray (box)) {\n            box = this.other (box);\n            rows = box;\n        }\n' + TAIL);
        expect (out).not.toContain ('boxList');
    });
    test ('negative: a taken name is skipped, never shadowed', () => {
        const out = print (HEAD + '        const responseList = 1;\n        if (Array.isArray (response)) {\n            rows = response;\n        }\n        this.other (responseList);\n' + TAIL);
        expect (out).toContain ('if responseRows, isArr := response.([]any); isArr {');
    });
    test ('negative: an else branch that copies the box keeps the wrap', () => {
        const out = print (HEAD + '        if (Array.isArray (response)) {\n            rows = response;\n        } else {\n            rows = response;\n        }\n' + TAIL);
        expect (out).not.toContain ('responseList');
    });
});

// a *string family method returning the base forceString hands that pointer on
describe ('h61g14: forceString returned from a *string family method', () => {
    const print = (base: string, body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h61g14c-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), 'export type Str = string | undefined;\nclass BaseExchange {\n' + base + '}\nexport default BaseExchange;\n');
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\nimport type { Str } from \'./base/Exchange.js\';\nclass x extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const FORCE = '    forceString (value: any): Str { return value; }\n';
    const METHOD = '    feeToPrecision (symbol: string, fee: any): Str {\n        if (fee === undefined) {\n            return undefined;\n        }\n        return this.forceString (fee);\n    }\n';
    test ('the base pointer is returned as is (fails on the base printer)', () => {
        const out = print (FORCE, METHOD);
        expect (out).toContain ('return this.ForceString(fee)');
        expect (out).toContain ('return nil');
        expect (out).not.toContain ('SafeStringPtr(');
    });
    test ('negative: a venue-declared forceString keeps the wrap', () => {
        const out = print ('', '    forceString (value: any): any { return value; }\n' + METHOD);
        expect (out).not.toContain ('return this.ForceString(fee)\n');
    });
    test ('negative: another any-returning call keeps the wrap', () => {
        const out = print (FORCE + '    other (value: any): any { return value; }\n', METHOD.replace ('this.forceString (fee)', 'this.other (fee)'));
        expect (out).not.toContain ('return this.Other(fee)\n');
    });
});
