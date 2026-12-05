import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h60g08: Array.isArray on decoded slots, Promise.all results and ternary heads', () => {
    const BASE = [
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeString (a, b, c?): string { return \'\'; }',
        '    parseJson (a): any { return {}; }',
        '    other (a): any { return a; }',
        '    async fetchIt (a): Promise<any> { return a; }',
        '}',
        '',
    ].join ('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n    publicGetB (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h60g08-'));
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
    test ('a slot of Promise.all over generated endpoints is decoded JSON', () => {
        const out = print ('    async m (a: any) {\n        const promises = [ this.publicGetA (a), this.publicGetB (a) ];\n        const results = await Promise.all (promises);\n        const first = this.safeValue (results, 0);\n        if (Array.isArray (first)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('if _, isArr := first.([]any); isArr {');
        expect (out).not.toContain ('IsArray(');
    });
    test ('a ternary head takes the comma-ok assertion', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        const data = this.safeValue (response, \'data\', {});\n        const row = Array.isArray (data) ? this.safeValue (data, 0) : this.safeValue (response, \'row\');\n        return row;\n    }\n');
        expect (out).toContain ('if _, isArr := data.([]any); isArr {');
        expect (out).not.toContain ('IsArray(');
    });
    test ('nil and wrong kinds fail the assertion: the operand stays the decoded box', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        const data = this.safeValue (response, \'missing\');\n        if (!Array.isArray (data)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('if _, isArr := data.([]any); !isArr {');
    });
    test ('a task that is not a generated endpoint keeps the helper', () => {
        const out = print ('    async m (a: any) {\n        const promises = [ this.publicGetA (a), this.fetchIt (a) ];\n        const results = await Promise.all (promises);\n        const first = this.safeValue (results, 0);\n        if (Array.isArray (first)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsArray(first)');
    });
    test ('a results list that is written or handed away keeps the helper', () => {
        const out = print ('    async m (a: any, extra: any) {\n        const results = await Promise.all ([ this.publicGetA (a), this.publicGetB (a) ]);\n        results[0] = extra;\n        const first = this.safeValue (results, 0);\n        if (Array.isArray (first)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsArray(first)');
        const escaped = print ('    async m (a: any) {\n        const results = await Promise.all ([ this.publicGetA (a), this.publicGetB (a) ]);\n        this.other (results);\n        const first = this.safeValue (results, 0);\n        if (Array.isArray (first)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (escaped).toContain ('IsArray(first)');
    });
    test ('a slot of a map of unknown origin, and a ternary over an unproven box, keep the helper', () => {
        const out = print ('    m (row: Dict, x: any) {\n        if (Array.isArray (row[\'bid\'])) {\n            return 1;\n        }\n        const y = Array.isArray (x) ? 1 : 2;\n        return y;\n    }\n');
        expect (out).not.toContain ('.([]any)');
        expect (out.split ('IsArray(').length).toBe (3);
    });
    test ('same-named locals of sibling blocks are separate boxes and separate task lists', () => {
        const out = print ('    async m (a: any, flag: boolean) {\n        if (flag) {\n            const promises = [ this.publicGetA (a) ];\n            promises.push (this.publicGetB (a));\n            const results = await Promise.all (promises);\n            const value = this.safeValue (results, 0);\n            if (Array.isArray (value)) {\n                return 1;\n            }\n        } else {\n            const promises = [ this.fetchIt (a) ];\n            const results = await Promise.all (promises);\n            const value = this.safeValue (results, 0);\n            if (Array.isArray (value)) {\n                return 2;\n            }\n        }\n        return 3;\n    }\n');
        expect (out.split ('if _, isArr := value.([]any); isArr {').length).toBe (2);
        expect (out.split ('IsArray(value)').length).toBe (2);
    });
    test ('a pushed task that is not a generated endpoint keeps the helper', () => {
        const out = print ('    async m (a: any) {\n        const promises = [ this.publicGetA (a) ];\n        promises.push (this.fetchIt (a));\n        const results = await Promise.all (promises);\n        const first = this.safeValue (results, 0);\n        if (Array.isArray (first)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsArray(first)');
    });
});
