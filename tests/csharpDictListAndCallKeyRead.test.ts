import { Transpiler } from '../src/transpiler';

describe('csharp dict-list and call-key element reads', () => {
    const config = {
        csharp: {
            parser: {
                ELEMENT_ACCESS_WRAPPER_OPEN: 'getValue(',
                ELEMENT_ACCESS_WRAPPER_CLOSE: ')',
            },
        },
    };

    test('emits native ContainsKey read for Dict[] loop element read', () => {
        const transpiler = new Transpiler(config);
        transpiler.csharpTranspiler.csharpDeclaredLocalTypeResolver = (decl: any) => {
            if (decl?.name?.text === 'rows') { return 'IList<object>'; }
            if (decl?.name?.text === 'key') { return 'string'; }
            if (decl?.name?.text === 'i') { return 'int'; }
            return undefined;
        };
        transpiler.csharpTranspiler.csharpExpressionTypeResolver = (node: any) => {
            if (node?.text === 'rows') { return 'IList<object>'; }
            if (node?.text === 'i') { return 'int'; }
            return undefined;
        };
        const ts = `
        type Dict = Record<string, any>;
        class Test {
            toArray (x: any): any[] { return []; }
            getList (objects: any, key: string) {
                const rows: Dict[] = this.toArray (objects);
                const results = [];
                for (let i = 0; i < rows.length; i++) {
                    results.push (rows[i][key]);
                }
                return results;
            }
        }`
        const out = transpiler.transpileCSharp(ts).content;
        expect(out).not.toContain('getValue(');
        expect(out).toContain('is IDictionary<string, object> rowDict');
        expect(out).toContain('.ContainsKey(key)');
    });

    test('emits single-eval pattern read for declared dict indexed by string-returning call', () => {
        const transpiler = new Transpiler(config);
        transpiler.csharpTranspiler.csharpDeclaredLocalTypeResolver = (decl: any) => {
            if (decl?.name?.text === 'tickers') { return 'Dictionary<string, object>'; }
            return undefined;
        };
        transpiler.csharpTranspiler.csharpExpressionTypeResolver = (node: any) => {
            if (node?.getText?.() === 'this.symbol(sym)' || node?.getText?.() === 'this.symbol (sym)') { return 'string?'; }
            return undefined;
        };
        const ts = `
        class Test {
            symbol (s: string): string { return s; }
            fetch (sym: string, raw: any) {
                const tickers = raw;
                return tickers[this.symbol (sym)];
            }
        }`
        const out = transpiler.transpileCSharp(ts).content;
        expect(out).not.toContain('getValue(');
        expect(out).toContain('is string dictKey');
        expect(out).toContain('tickers.ContainsKey(dictKey');
    });
});
