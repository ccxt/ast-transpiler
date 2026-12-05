import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h59g10: Array.isArray on a decoded JSON box', () => {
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
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h59g10-'));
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
    test ('an awaited endpoint box tests through the comma-ok assertion in the if init clause', () => {
        const out = print ('    async m (a: any) {\n        let response = await this.publicGetA (a);\n        if (Array.isArray (response)) {\n            response = this.safeValue (response, 0);\n        }\n        return response;\n    }\n');
        expect (out).toContain ('if _, isArr := response.([]any); isArr {');
        expect (out).not.toContain ('IsArray(');
    });
    test ('a negated test and a conjunction keep their shape around the bound flag', () => {
        const out = print ('    async m (a: any, flag: boolean) {\n        const response = await this.publicGetA (a);\n        if (!Array.isArray (response)) {\n            return 1;\n        }\n        if (flag && Array.isArray (response)) {\n            return 2;\n        }\n        return 3;\n    }\n');
        expect (out).toContain ('if _, isArr := response.([]any); !isArr {');
        expect (out).toMatch (/if _, isArr := response\.\(\[\]any\); .*&& isArr \{/);
        expect (out).not.toContain ('IsArray(');
    });
    test ('a reader over decoded JSON and parsed JSON are decoded values', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        const data = this.safeValue (response, \'data\', {});\n        const parsed = this.parseJson (this.safeString (response, \'s\'));\n        let n = 0;\n        if (Array.isArray (data)) {\n            n = 1;\n        } else if (Array.isArray (parsed)) {\n            n = 2;\n        }\n        return n;\n    }\n');
        expect (out).toContain ('if _, isArr := data.([]any); isArr {');
        expect (out).toContain ('} else if _, isArr := parsed.([]any); isArr {');
    });
    test ('a flag local binds the comma-ok result', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        const isList = Array.isArray (response);\n        if (!isList) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('_, isList := response.([]any)\n');
        expect (out).not.toContain ('IsArray(');
    });
    test ('the response slot of a venue handleErrors is the decoded body', () => {
        const out = print ('    handleErrors (code: number, reason: string, url: string, method: string, headers: Dict, body: string, response: any, requestHeaders: any, requestBody: any) {\n        if (Array.isArray (response)) {\n            return 1;\n        }\n        return undefined;\n    }\n');
        expect (out).toContain ('if _, isArr := response.([]any); isArr {');
    });
    test ('a venue-local parameter fed decoded JSON by every caller', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        return this.pick (response);\n    }\n    pick (rows: any) {\n        if (Array.isArray (rows)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('if _, isArr := rows.([]any); isArr {');
    });
    test ('a nil-seeded box every branch writes from an endpoint is asserted', () => {
        const out = print ('    async m (a: any, flag: boolean) {\n        let response = undefined;\n        if (flag) {\n            response = await this.publicGetA (a);\n        } else {\n            response = await this.publicGetA ({});\n        }\n        if (!Array.isArray (response)) {\n            response = [ response ];\n        }\n        return response;\n    }\n');
        expect (out).toContain ('if _, isArr := response.([]any); !isArr {');
        expect (out).not.toContain ('IsArray(');
    });
    test ('a box copied from a decoded box is asserted', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        let payload = response;\n        if (Array.isArray (payload)) {\n            payload = { \'data\': payload };\n        }\n        return payload;\n    }\n');
        expect (out).toContain ('if _, isArr := payload.([]any); isArr {');
    });
    test ('a local declared with a Go type is never asserted', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        const rows: Dict = this.other (response);\n        const n: string = this.safeString (response, \'k\', \'\');\n        if (Array.isArray (rows) || Array.isArray (n)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).not.toContain ('.([]any)');
    });
    test ('a source whose member is written keeps the helper', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        response[\'data\'] = this.other (a);\n        const data = this.safeValue (response, \'data\');\n        if (Array.isArray (data)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsArray(data)');
        expect (out).not.toContain ('.([]any)');
    });
    test ('a box written by an unknown producer keeps the helper', () => {
        const out = print ('    async m (a: any) {\n        let response = await this.publicGetA (a);\n        response = this.other (response);\n        if (Array.isArray (response)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsArray(response)');
        expect (out).not.toContain ('.([]any)');
    });
    test ('an awaited non-endpoint method keeps the helper', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.fetchIt (a);\n        if (Array.isArray (response)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsArray(response)');
    });
    test ('a parameter a caller feeds an unproven value keeps the helper', () => {
        const out = print ('    m (a: any) {\n        return this.pick (this.other (a));\n    }\n    pick (rows: any) {\n        if (Array.isArray (rows)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsArray(rows)');
    });
    test ('an optional parameter and a reader default of unknown origin keep the helper', () => {
        const out = print ('    async m (a: any, params = {}) {\n        const response = await this.publicGetA (a);\n        const data = this.safeValue (response, \'data\', a);\n        if (Array.isArray (params)) {\n            return 1;\n        }\n        if (Array.isArray (data)) {\n            return 2;\n        }\n        return 3;\n    }\n');
        expect (out).toContain ('IsArray(params)');
        expect (out).toContain ('IsArray(data)');
    });
    test ('a typeof test in the same condition keeps the helper', () => {
        const out = print ('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        if ((typeof response !== \'string\') && !Array.isArray (response)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsArray(response)');
    });
});
