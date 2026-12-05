import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

const config = { 'verbose': false, 'csharp': { 'parser': { 'NUM_LINES_END_FILE': 0 } } };

describe ('h105c02 C# native toArray and collection-list lowerings', () => {
    test ('Array.isArray guard single-assignment binds pattern variable without cast', () => {
        const ts =
            'class ex {\n' +
            '    f (response: any) {\n' +
            '        let rows: any[] = [];\n' +
            '        if (Array.isArray (response)) {\n' +
            '            rows = response;\n' +
            '        }\n' +
            '        return rows;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toMatch (/if \(\(response is IList<object> hxList\d+\)\)/);
        expect (out).toMatch (/rows = hxList\d+;/);
        expect (out).not.toContain ('((List<object>)');
    });

    test ('Array.isArray guard does NOT rewrite when operand has a typed List<T> declaration', () => {
        const ts =
            'class ex {\n' +
            '    f (response: any) {\n' +
            '        let rows: any[] = [];\n' +
            '        if (Array.isArray (response)) {\n' +
            '            rows = response;\n' +
            '        }\n' +
            '        return rows;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'response') ? 'List<string>' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).not.toMatch (/response is IList<object> hxList/);
    });

    test ('Array.isArray guard does NOT bind IList<object> into concrete List<object> target', () => {
        const ts =
            'class ex {\n' +
            '    f (response: any) {\n' +
            '        let rows: any[] = [];\n' +
            '        if (Array.isArray (response)) {\n' +
            '            rows = response;\n' +
            '        }\n' +
            '        return rows;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'rows') ? 'List<object>' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).not.toMatch (/response is IList<object> hxList/);
    });

    test ('Array.isArray ternary with safeList fallback binds IList<object> pattern variable', () => {
        const ts =
            'class ex {\n' +
            '    safeList (d: any, k: string, def: any[]): any[] { return def; }\n' +
            '    f (response: any) {\n' +
            '        const raw = Array.isArray (response) ? response : this.safeList (response, "data", []);\n' +
            '        return raw;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'response') ? 'Dictionary<string, object>' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toMatch (/\(response is IList<object> hxList\d+\) \? hxList\d+ : this\.safeList\(response, "data", new List<object>\(\) \{\}\)/);
    });

    test ('Array.isArray ternary keeps fallback helper when else branch is unproven object', () => {
        const ts =
            'class ex {\n' +
            '    safeValue (d: any, k: string): any { return undefined; }\n' +
            '    f (response: any) {\n' +
            '        const raw = Array.isArray (response) ? response : this.safeValue (response, "data");\n' +
            '        return raw;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).not.toMatch (/hxList\d+/);
    });

    test ('ternary mixing this.sort and IList<object> parameter boxes sort arm with new List<object>', () => {
        const ts =
            'class ex {\n' +
            '    symbols: string[] = [];\n' +
            '    sort (xs: any): string[] { return []; }\n' +
            '    f (symbols: any) {\n' +
            '        const out = (symbols === undefined) ? this.sort (this.symbols) : symbols;\n' +
            '        return out;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'symbols') ? 'IList<object>' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('new List<object>(this.sort(this.symbols)) : symbols');
    });

    test ('dead typeof x === string guard on List<object> local is omitted', () => {
        const ts =
            'class ex {\n' +
            '    parseJson (x: any): any { return x; }\n' +
            '    f (raw: any) {\n' +
            '        let response = raw;\n' +
            '        if (typeof response === "string") {\n' +
            '            response = this.parseJson (response);\n' +
            '        }\n' +
            '        return response;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'response') ? 'List<object>' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).not.toContain ('is string');
        expect (out).not.toContain ('this.parseJson');
    });

    test ('typeof x === string guard on untyped object local is preserved', () => {
        const ts =
            'class ex {\n' +
            '    parseJson (x: any): any { return x; }\n' +
            '    f (raw: any) {\n' +
            '        let response = raw;\n' +
            '        if (typeof response === "string") {\n' +
            '            response = this.parseJson (response);\n' +
            '        }\n' +
            '        return response;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('is string');
        expect (out).toContain ('this.parseJson');
    });

    test ('guarded indexed toArray(filterByArray(list, key, undefined, flag)) lowers to indexBy Values', () => {
        const ts =
            'class ex {\n' +
            '    toArray (x: any): any[] { return []; }\n' +
            '    filterByArray (a: any, k: string, v: any, idx: any): any { return a; }\n' +
            '    f (result: any, indexed: any) {\n' +
            '        if (indexed) {\n' +
            '            result = this.toArray (this.filterByArray (result, "currency", undefined, indexed));\n' +
            '        }\n' +
            '        return result;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'result') ? 'IList<object>' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('new List<object>(this.indexBy(result, "currency").Values)');
        expect (out).not.toContain ('this.toArray(');
    });

    test ('unguarded indexed toArray(filterByArray(...)) keeps toArray', () => {
        const ts =
            'class ex {\n' +
            '    toArray (x: any): any[] { return []; }\n' +
            '    filterByArray (a: any, k: string, v: any, idx: any): any { return a; }\n' +
            '    f (result: any, indexed: any) {\n' +
            '        result = this.toArray (this.filterByArray (result, "currency", undefined, indexed));\n' +
            '        return result;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'result') ? 'IList<object>' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('this.toArray(');
    });

    test ('Object.keys on Dictionary<string, IList<object>> receiver omits IDictionary cast', () => {
        const ts =
            'class ex {\n' +
            '    f () {\n' +
            '        const buckets: any = {};\n' +
            '        const keys = Object.keys (buckets);\n' +
            '        return keys;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpDeclaredReceiverType = (node) => (node?.text === 'buckets') ? 'Dictionary<string, IList<object>>' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('new List<object>(buckets.Keys)');
        expect (out).not.toContain ('((IDictionary<string,object>)buckets)');
    });

    test ('csharpTypedCollectionToListArg converts declared Dict and List<Dict> natively', () => {
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h105c02-'));
        const file = path.join (dir, 'ts', 'src', 'sample.ts');
        fs.mkdirSync (path.dirname (file), { recursive: true });
        fs.writeFileSync (file,
            'class ex {\n' +
            '    parseCurrencies (x: any): any { return x; }\n' +
            '    f (dictVal: any, typedRows: any, unknownVal: any) {\n' +
            '        this.parseCurrencies (dictVal);\n' +
            '        this.parseCurrencies (typedRows);\n' +
            '        this.parseCurrencies (unknownVal);\n' +
            '    }\n' +
            '}\n');
        const t = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'callSiteArgTypes': { 'parseCurrencies': { 0: 'IList<object>' } } } });
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => {
            if (node?.text === 'dictVal') { return 'Dictionary<string, object>'; }
            if (node?.text === 'typedRows') { return 'List<Dictionary<string, object>>'; }
            return undefined;
        };
        const out = t.transpileCSharpByPath (file).content;
        expect (out).toContain ('(dictVal == null ? null : new List<object>(dictVal.Values))');
        expect (out).toContain ('(typedRows == null ? null : new List<object>(typedRows))');
        expect (out).toContain ('this.parseCurrencies(unknownVal)');
    });

    test ('Array.isArray else-if guard binds pattern variable for declared Dictionary operand', () => {
        const ts =
            'class ex {\n' +
            '    f (response: any, rows: any) {\n' +
            '        let liquidationsList: any[] = [];\n' +
            '        if (rows !== undefined) {\n' +
            '            liquidationsList = rows;\n' +
            '        } else if (Array.isArray (response)) {\n' +
            '            liquidationsList = response;\n' +
            '        }\n' +
            '        return liquidationsList;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => {
            if (node?.text === 'response') { return 'Dictionary<string, object>'; }
            if (node?.text === 'liquidationsList') { return 'IList<object>'; }
            return undefined;
        };
        const out = t.transpileCSharp (ts).content;
        expect (out).toMatch (/else if \(\(response is IList<object> hxList\d+\)\)/);
        expect (out).toMatch (/liquidationsList = hxList\d+;/);
        expect (out).not.toContain ('((List<object>)');
    });
});
