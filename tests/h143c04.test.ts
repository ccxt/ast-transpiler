import { Transpiler } from '../src/transpiler';

const config = {
    'verbose': false,
    'csharp': {
        'parser': {
            'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(',
            'ELEMENT_ACCESS_WRAPPER_CLOSE': ')',
        },
    },
};

describe ('H143-C04 native C# toArray lowering', () => {
    test ('exchange.toArray(dict) lowers to Values list when local is declared Dictionary<string, object>', () => {
        const ts =
            'function testToArray () {\n' +
            '    const obj1 = { "a": 1, "b": 2 };\n' +
            '    const result1 = exchange.toArray (obj1);\n' +
            '    return result1;\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpDeclaredLocalDictType = (node) => (node?.text === 'obj1') ? 'Dictionary<string, object>' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('(obj1 == null ? null : new List<object>(obj1.Values))');
        expect (out).not.toContain ('exchange.toArray(');
    });

    test ('exchange.toArray(x) keeps toArray when local is not a declared dictionary', () => {
        const ts =
            'function testToArray (x: any) {\n' +
            '    const result1 = exchange.toArray (x);\n' +
            '    return result1;\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('exchange.toArray(x)');
    });

    test ('this.toArray(xs) elides when xs is statically declared List<object>', () => {
        const ts =
            'class ex {\n' +
            '    toArray (x: any): any[] { return []; }\n' +
            '    parseFundingRates (xs: any[]): any { return xs; }\n' +
            '    f (response: any) {\n' +
            '        return this.parseFundingRates (this.toArray (response));\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'response') ? 'List<object>' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('this.parseFundingRates(response)');
        expect (out).not.toContain ('this.toArray(');
    });

    test ('this.toArray(this.markets) lowers to Values list directly', () => {
        const ts =
            'class ex {\n' +
            '    markets: any;\n' +
            '    toArray (x: any): any[] { return []; }\n' +
            '    f () {\n' +
            '        const xs = this.toArray (this.markets);\n' +
            '        return xs;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('(this.markets == null ? null : new List<object>(this.markets.Values))');
        expect (out).not.toContain ('this.toArray(');
    });

    test ('this.toArray(cache) keeps toArray when operand is ArrayCache or untyped object', () => {
        const ts =
            'class ex {\n' +
            '    toArray (x: any): any[] { return []; }\n' +
            '    f (cache: any, raw: any) {\n' +
            '        const a = this.toArray (cache);\n' +
            '        const b = this.toArray (raw);\n' +
            '        return [ a, b ];\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'cache') ? 'ccxt.pro.ArrayCache' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('this.toArray(cache)');
        expect (out).toContain ('this.toArray(raw)');
    });

    test ('csharpListParamArgs does not re-wrap this.toArray(xs) when csharpH143C04ToArray elided it', () => {
        const fs = require ('fs');
        const os = require ('os');
        const path = require ('path');
        const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h143c04-'));
        try {
            const baseDir = path.join (root, 'ts', 'src', 'base');
            fs.mkdirSync (baseDir, { recursive: true });
            const baseFile = path.join (baseDir, 'Exchange.ts');
            const exFile = path.join (root, 'ts', 'src', 'aster.ts');
            fs.writeFileSync (baseFile,
                'export class Exchange {\n' +
                '    toArray (x: any): any[] { return []; }\n' +
                '    parseFundingRates (xs: any[]): any { return xs; }\n' +
                '}\n'
            );
            fs.writeFileSync (exFile,
                'import { Exchange } from "./base/Exchange";\n' +
                'export class aster extends Exchange {\n' +
                '    f (response: any) {\n' +
                '        return this.parseFundingRates (this.toArray (response));\n' +
                '    }\n' +
                '}\n'
            );
            const t = new Transpiler (config);
            (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'response') ? 'List<object>' : undefined;
            const out = t.transpileCSharpByPath (exFile).content;
            expect (out).toContain ('this.parseFundingRates(response)');
            expect (out).not.toContain ('this.toArray(');
        } finally {
            fs.rmSync (root, { recursive: true, force: true });
        }
    });
});
