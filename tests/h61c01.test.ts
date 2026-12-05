import { Transpiler } from '../src/transpiler';
import { describe, test, expect } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PARSER = { 'NUM_LINES_END_FILE': 0, 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' };
const HELPERS = '    safeString (a: any, b: any): string | undefined { return undefined; }\n    use (a: any): any { return a; }\n';

function emit (body: string): string {
    const t: any = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': PARSER } } as any);
    // the embedding build layer's record of the string locals and int counters
    t.csharpTranspiler.csharpLocalTypeOf = (n: any) => ((n?.text === 'rateKey') ? 'string?' : undefined);
    t.csharpTranspiler.csharpExpressionTypeResolver = (n: any) => ((n?.text === 'i') ? 'int' : undefined);
    const dir = path.join (fs.mkdtempSync (path.join (os.tmpdir (), 'h61c01-')), 'ts', 'src');
    fs.mkdirSync (dir, { recursive: true });
    const file = path.join (dir, 'venue.ts');
    fs.writeFileSync (file, 'type Dict = { [key: string]: any };\nclass Test {\n' + HELPERS + body + '\n}\n');
    return t.transpileCSharpByPath (file).content;
}

const REDUCE = (branch: string) => '    reduce (code: string, rate: string) {\n        const reduced: Dict = {};\n        reduced[code] = {};\n'
    + '        const rateKey: string = rate;\n        if (rateKey in reduced[code]) {\n' + branch + '        }\n        return 0;\n    }';

describe ('h61c01 reads of the key an `in` test found', () => {
    test ('a read and a nested write go through the bound dictionary', () => {
        const out = emit (REDUCE ('            const previous = this.safeString (reduced[code][rateKey], \'cost\');\n            reduced[code][rateKey][\'cost\'] = previous;\n'));
        expect (out).toMatch (/ is IDictionary<string, object> inOpDict0 && rateKey != null && inOpDict0\.ContainsKey\(rateKey\)\)/);
        expect (out).toContain ('this.safeString(inOpDict0[rateKey], "cost")');
        expect (out).toContain ('inOpDict0[rateKey])["cost"] = previous');
        expect (out).not.toContain ('getValue(getValue(');
    });
    test ('a branch that rebinds the row or the key keeps the helper', () => {
        const row = emit (REDUCE ('            reduced[code] = {};\n            this.use (reduced[code][rateKey]);\n'));
        expect (row).not.toContain ('inOpDict0[rateKey]');
        const whole = emit (REDUCE ('            this.use (reduced);\n            this.use (reduced[code][rateKey]);\n'));
        expect (whole).not.toContain ('inOpDict0[rateKey]');
        const slot = emit (REDUCE ('            reduced[code][rateKey] = 1;\n            this.use (reduced[code][rateKey]);\n'));
        expect (slot).not.toContain ('this.use(inOpDict0[rateKey])');
    });
    test ('another key, the else branch and a closure keep the helper', () => {
        const other = emit (REDUCE ('            this.use (reduced[code][code]);\n'));
        expect (other).not.toContain ('inOpDict0[');
        const after = emit ('    reduce (code: string, rate: string) {\n        const reduced: Dict = {};\n        reduced[code] = {};\n        const rateKey: string = rate;\n'
            + '        if (rateKey in reduced[code]) {\n            return 1;\n        } else {\n            this.use (reduced[code][rateKey]);\n        }\n        return 0;\n    }');
        expect (after).not.toContain ('inOpDict0[rateKey]');
    });
});

describe ('h61c01 element reads under a flag holding the list test', () => {
    const FLAG = (decl: string, body: string) => '    parse (response: any, n: number) {\n        ' + decl + ' isArray = Array.isArray (response);\n        for (let i = 0; i < n; i++) {\n'
        + '            if (isArray) {\n' + body + '            }\n        }\n    }';
    test ('the flag test binds the list and the read keeps the past-the-end null answer', () => {
        const out = emit (FLAG ('const', '                this.use (response[i]);\n'));
        expect (out).toMatch (/if \(\(isArray && response is System\.Collections\.IList hxLen\d+\)\)/);
        expect (out).toMatch (/this\.use\(\(i < hxLen\d+\.Count \? hxLen\d+\[i\] : null\)\)/);
        expect (out).not.toContain ('getValue(response, i)');
    });
    test ('a let flag, a rebound value, a string key and a write keep the helper', () => {
        expect (emit (FLAG ('let', '                this.use (response[i]);\n'))).toContain ('getValue(response, i)');
        const rebound = emit ('    parse (response: any, n: number) {\n        const isArray = Array.isArray (response);\n        response = this.use (response);\n        for (let i = 0; i < n; i++) {\n'
            + '            if (isArray) {\n                this.use (response[i]);\n            }\n        }\n    }');
        expect (rebound).toContain ('getValue(response, i)');
        expect (emit (FLAG ('const', '                this.use (response[\'k\']);\n'))).not.toMatch (/hxLen/);
        expect (emit (FLAG ('const', '                response[i] = 1;\n'))).not.toMatch (/hxLen/);
    });
    test ('a read outside the flag branch keeps the helper', () => {
        const out = emit ('    parse (response: any, n: number) {\n        const isArray = Array.isArray (response);\n        for (let i = 0; i < n; i++) {\n            this.use (response[i]);\n        }\n        return isArray;\n    }');
        expect (out).toContain ('getValue(response, i)');
    });
});

describe ('h61c01 a destructured string slot as a section key', () => {
    const THIS: any = { 'urls': { type: 'IDictionary<string, object>', initializer: 'new dict()', views: { api: { view: 'urlsApi', sections: 'urlsApiSections' } }, refresh: 'RefreshUrlsViews' } };
    const SRC = 'class BaseExchange {\n    urls!: { api: any, [key: string]: any };\n    pair (): any[] { return []; }\n    f () {\n        const [ kind, rest ] = this.pair ();\n        return [ this.urls["api"]["ws"][kind], rest ];\n    }\n}\n';
    function printed (slot: string | undefined): string {
        const t: any = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': PARSER } } as any);
        const csharp: any = t.csharpTranspiler;
        csharp.csharpDeclaredMemberType = (owner: string, name: string) => ((owner === 'this') ? THIS[name] : undefined);
        csharp.csharpDestructuredStringSlotType = (n: any) => ((n?.text === 'kind') ? slot : undefined);
        return t.transpileCSharp (SRC).content;
    }
    test ('the slot the build layer prints as a string reads the section with the null-key test', () => {
        expect (printed ('string?')).toContain ('(this.urlsApiSections.ContainsKey("ws") && kind != null && this.urlsApiSections["ws"].ContainsKey(kind) ? this.urlsApiSections["ws"][kind] : null)');
    });
    test ('a slot with no string proof keeps the helper', () => {
        expect (printed (undefined)).not.toContain ('urlsApiSections["ws"]');
        expect (printed ('object')).not.toContain ('urlsApiSections["ws"]');
    });
});
