import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h58g07: typeof x === \'string\' on a pointer-free box', () => {
    const BASE = [
        'export class Exchange {',
        '    urls: any = {};',
        '    safeString (a, b, c?) { return \'\'; }',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    parseJson (a): any { return {}; }',
        '    other (a): any { return a; }',
        '    async fetchIt (a): Promise<any> { return a; }',
        '}',
        '',
    ].join ('\n');
    const HEADER = 'import { Exchange } from \'./base/Exchange\';\ntype Str = string | undefined;\ntype Dict = {[key: string]: any};\ntype List = any[];\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h58g07-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (src, 'ex.ts'), HEADER + 'export class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    test ('an awaited box tests through the comma-ok assertion in the if init clause', () => {
        const out = print ('    async m (a: any) {\n        let response = await this.fetchIt (a);\n        if (typeof response === \'string\') {\n            response = this.parseJson (response);\n        }\n        return response;\n    }\n');
        expect (out).toContain ('if _, isStr := response.(string); isStr {');
        expect (out).not.toContain ('IsString(');
    });
    test ('a negated test and a conjunction keep their shape around the bound flag', () => {
        const out = print ('    m (a: any, flag: boolean) {\n        let hosts = this.safeValue (a, \'k\');\n        if (typeof hosts !== \'string\') {\n            hosts = this.safeValue (hosts, \'j\');\n            if ((typeof hosts !== \'string\') && flag) {\n                hosts = this.safeValue (hosts, \'i\');\n            }\n        }\n        return hosts;\n    }\n');
        expect (out).toContain ('if _, isStr := hosts.(string); !isStr {');
        expect (out).toContain ('if _, isStr := hosts.(string); !isStr && EvalTruthy(flag) {');
        expect (out).not.toContain ('IsString(');
    });
    test ('an else-if arm binds its own flag', () => {
        const out = print ('    m (a: any) {\n        const e = this.safeValue (a, \'k\');\n        let n = 0;\n        if (e === undefined) {\n            n = 1;\n        } else if (typeof e === \'string\') {\n            n = 2;\n        }\n        return n;\n    }\n');
        expect (out).toContain ('} else if _, isStr := e.(string); isStr {');
    });
    test ('a flag local binds the comma-ok result', () => {
        const out = print ('    m (a: any) {\n        const e = this.safeValue (a, \'k\');\n        const isString = (typeof e === \'string\');\n        if (isString) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('_, isString := e.(string)\n');
        expect (out).toContain ('if isString {');
        expect (out).not.toContain ('IsString(');
    });
    test ('the urls slot is read directly', () => {
        const out = print ('    m () {\n        if (typeof this.urls[\'api\'] === \'string\') {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('if _, isStr := this.Urls["api"].(string); isStr {');
    });
    test ('an optional parameter bound through GetArg is a plain value', () => {
        const out = print ('    m (a: any, symbol: any = undefined) {\n        if (typeof symbol !== \'string\') {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('if _, isStr := symbol.(string); !isStr {');
    });
    test ('a taken flag name moves to the next one', () => {
        const out = print ('    m (a: any) {\n        const isStr = 1;\n        const e = this.safeValue (a, \'k\');\n        if (typeof e === \'string\') {\n            return isStr;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('if _, isStr2 := e.(string); isStr2 {');
    });
    test ('a typeof number test keeps its helper', () => {
        const out = print ('    m (a: any) {\n        const e = this.safeValue (a, \'k\');\n        if (typeof e === \'number\') {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('if IsNumber(e) {');
    });
    test ('two typeof tests in one condition keep the helper', () => {
        const out = print ('    m (a: any) {\n        const e = this.safeValue (a, \'k\');\n        const f = this.safeValue (a, \'j\');\n        if ((typeof e === \'string\') || (typeof f === \'string\')) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsString(e)');
        expect (out).toContain ('IsString(f)');
    });
    test ('a raw row union parameter is a plain value', () => {
        const out = print ('    parseRow (row: Dict | List | string) {\n        const rowIsString = typeof row === \'string\';\n        if (!rowIsString) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('_, rowIsString := row.(string)\n');
    });
    test ('an any parameter every caller hands a plain value is a plain value', () => {
        const out = print ('    parseIds (ids: any) {\n        if (typeof ids === \'string\') {\n            return 1;\n        }\n        return 2;\n    }\n    m (a: any) {\n        return this.parseIds (this.safeValue (a, \'k\'));\n    }\n');
        expect (out).toContain ('if _, isStr := ids.(string); isStr {');
    });
    test ('an any parameter one caller hands a nullable string keeps the helper', () => {
        const out = print ('    parseIds (ids: any) {\n        if (typeof ids === \'string\') {\n            return 1;\n        }\n        return 2;\n    }\n    m (a: any) {\n        const s = this.safeString (a, \'j\');\n        this.parseIds (s);\n        return this.parseIds (this.safeValue (a, \'k\'));\n    }\n');
        expect (out).toContain ('if IsString(ids) {');
    });
    test ('a nullable string parameter keeps the helper', () => {
        const out = print ('    code (c: Str) {\n        if (typeof c === \'string\') {\n            return 1;\n        }\n        return 2;\n    }\n    m (a: any) {\n        return this.code (this.safeString (a, \'k\'));\n    }\n');
        expect (out).not.toContain ('.(string)');
    });
    test ('a map slot may hold a pointer and keeps the helper', () => {
        const out = print ('    m (d: Dict) {\n        const fresh: Dict = {};\n        fresh[\'a\'] = 1;\n        const value = fresh[\'a\'];\n        if (typeof value === \'string\') {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsString(value)');
    });
    test ('a string test paired with Array.isArray keeps the helper', () => {
        const out = print ('    m (a: any) {\n        const e = this.safeValue (a, \'k\');\n        if ((typeof e !== \'string\') && !Array.isArray (e)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsString(e)');
    });
    test ('a local named string keeps the helper', () => {
        const out = print ('    m (a: any) {\n        const string = this.safeValue (a, \'j\');\n        const e = this.safeValue (a, \'k\');\n        if (typeof e === \'string\') {\n            return string;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsString(e)');
    });
    test ('a nullable string parameter tests against nil', () => {
        const out = print ('    code (c: Str) {\n        if (typeof c === \'string\') {\n            return 1;\n        }\n        return 2;\n    }\n    m (a: any) {\n        return this.code (this.safeString (a, \'k\'));\n    }\n');
        expect (out).toMatch (/if (IsString\(c\)|c != nil) \{/);
    });
    test ('a required any parameter may carry a pointer and keeps the helper', () => {
        const out = print ('    m (a: any) {\n        if (typeof a === \'string\') {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('if IsString(a) {');
    });
    test ('a box written from an unknown call keeps the helper', () => {
        const out = print ('    m (a: any) {\n        let e = this.safeValue (a, \'k\');\n        e = this.other (a);\n        if (typeof e === \'string\') {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('if IsString(e) {');
    });
    test ('a box written from a nullable string reader keeps the helper', () => {
        const out = print ('    m (a: any) {\n        let e = this.safeValue (a, \'k\');\n        const s = this.safeString (a, \'j\');\n        e = s;\n        if (typeof e === \'string\') {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsString(e)');
    });
    test ('a destructured box keeps the helper', () => {
        const out = print ('    m (a: any) {\n        let e = this.safeValue (a, \'k\');\n        let f = 1;\n        [ e, f ] = this.other (a);\n        if (typeof e === \'string\') {\n            return f;\n        }\n        return 2;\n    }\n');
        expect (out).toContain ('IsString(e)');
    });
    test ('a reassigned flag local keeps the helper', () => {
        const out = print ('    m (a: any) {\n        const e = this.safeValue (a, \'k\');\n        let isString = (typeof e === \'string\');\n        isString = false;\n        return isString;\n    }\n');
        expect (out).toContain ('IsString(e)');
    });
});
