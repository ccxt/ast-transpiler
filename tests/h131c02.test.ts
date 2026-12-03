import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

const baseConfig = {
    'verbose': false,
    'csharp': {
        'parser': {
            'NUM_LINES_END_FILE': 0,
            'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(',
            'ELEMENT_ACCESS_WRAPPER_CLOSE': ')',
        },
    },
};

function transpileInPredictionTemp (src: string, extraCsharp: any = {}): string {
    const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h131c02-'));
    const predDir = path.join (dir, 'ts', 'src', 'prediction');
    fs.mkdirSync (predDir, { recursive: true });
    const file = path.join (predDir, 'sample.ts');
    fs.writeFileSync (file, src);
    try {
        const cfg = {
            'verbose': false,
            'csharp': Object.assign ({
                'parser': {
                    'NUM_LINES_END_FILE': 0,
                    'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(',
                    'ELEMENT_ACCESS_WRAPPER_CLOSE': ')',
                },
            }, extraCsharp),
        };
        const t = new Transpiler (cfg);
        return t.transpileCSharpByPath (file).content;
    } finally {
        fs.rmSync (dir, { recursive: true, force: true });
    }
}

describe ('h131c02 C# dict-list Promise.all and IReadOnlyList<object> lowerings', () => {
    test ('Promise.all of dict-list typed cores unpacked by safeList emits direct Result assignments', () => {
        const ts =
            'type Dict = { [key: string]: any };\n' +
            'class sample {\n' +
            '    safeList (a: any, k: any, d: any = undefined): any[] { return d; }\n' +
            '    async fetchRawA (): Promise<Dict[]> { return []; }\n' +
            '    async fetchRawB (): Promise<Dict[]> { return []; }\n' +
            '    async run () {\n' +
            '        let rawA = [];\n' +
            '        let rawB = [];\n' +
            '        const responses = await Promise.all ([ this.fetchRawA (), this.fetchRawB () ]);\n' +
            '        rawA = this.safeList (responses, 0, []);\n' +
            '        rawB = this.safeList (responses, 1, []);\n' +
            '        return rawA;\n' +
            '    }\n' +
            '}\n';
        const out = transpileInPredictionTemp (ts, {
            'typedCores': {
                'base': {},
                'prediction': {
                    'fetchRawA': 'List<Dictionary<string, object>>',
                    'fetchRawB': 'List<Dictionary<string, object>>',
                },
                'snapshot': {},
                'venue': {},
            },
        });
        expect (out).toMatch (/rawA = hxauTask\d+_0\.Result \?\? new List<Dictionary<string, object>>\(\) \{\};/);
        expect (out).toMatch (/rawB = hxauTask\d+_1\.Result \?\? new List<Dictionary<string, object>>\(\) \{\};/);
        expect (out).not.toContain ('List<object> responses');
        expect (out).not.toContain ('this.safeList(responses');
    });

    test ('Promise.all keeps List<object> holder when responses is referenced elsewhere', () => {
        const ts =
            'type Dict = { [key: string]: any };\n' +
            'class sample {\n' +
            '    safeList (a: any, k: any, d: any = undefined): any[] { return d; }\n' +
            '    async fetchRawA (): Promise<Dict[]> { return []; }\n' +
            '    async fetchRawB (): Promise<Dict[]> { return []; }\n' +
            '    async run () {\n' +
            '        let rawA = [];\n' +
            '        let rawB = [];\n' +
            '        const responses = await Promise.all ([ this.fetchRawA (), this.fetchRawB () ]);\n' +
            '        rawA = this.safeList (responses, 0, []);\n' +
            '        rawB = this.safeList (responses, 1, []);\n' +
            '        return responses;\n' +
            '    }\n' +
            '}\n';
        const out = transpileInPredictionTemp (ts, {
            'typedCores': {
                'base': {},
                'prediction': {
                    'fetchRawA': 'List<Dictionary<string, object>>',
                    'fetchRawB': 'List<Dictionary<string, object>>',
                },
                'snapshot': {},
                'venue': {},
            },
        });
        expect (out).toContain ('List<object> responses = new List<object>');
        expect (out).toContain ('this.safeList(responses, 0');
    });

    test ('Promise.all keeps List<object> holder for non-dict-list cores', () => {
        const ts =
            'type Dict = { [key: string]: any };\n' +
            'class sample {\n' +
            '    safeList (a: any, k: any, d: any = undefined): any[] { return d; }\n' +
            '    async fetchPlainA (): Promise<Dict> { return {}; }\n' +
            '    async fetchPlainB (): Promise<Dict> { return {}; }\n' +
            '    async run () {\n' +
            '        let rawA = [];\n' +
            '        let rawB = [];\n' +
            '        const responses = await Promise.all ([ this.fetchPlainA (), this.fetchPlainB () ]);\n' +
            '        rawA = this.safeList (responses, 0, []);\n' +
            '        rawB = this.safeList (responses, 1, []);\n' +
            '        return rawA;\n' +
            '    }\n' +
            '}\n';
        const out = transpileInPredictionTemp (ts, {
            'typedCores': {
                'base': {},
                'prediction': {},
                'snapshot': {},
                'venue': {},
            },
        });
        expect (out).toContain ('List<object> responses = new List<object>');
    });

    test ('IReadOnlyList<object> call-site passes List<Dictionary<string, object>> bare and converts Dictionary via .Values', () => {
        const ts =
            'type Dict = { [key: string]: any };\n' +
            'class sample {\n' +
            '    consume (rows: any): any { return rows; }\n' +
            '    f (rows: Dict[], dictVal: Dict) {\n' +
            '        const a = this.consume (rows);\n' +
            '        const b = this.consume (dictVal);\n' +
            '        return [ a, b ];\n' +
            '    }\n' +
            '}\n';
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h131c02-ro-'));
        const srcDir = path.join (dir, 'ts', 'src');
        fs.mkdirSync (srcDir, { recursive: true });
        const file = path.join (srcDir, 'sample.ts');
        fs.writeFileSync (file, ts);
        try {
            const cfg = {
                'verbose': false,
                'csharp': {
                    'parser': { 'NUM_LINES_END_FILE': 0 },
                    'callSiteArgTypes': { 'consume': { 0: 'IReadOnlyList<object>' } },
                },
            };
            const t = new Transpiler (cfg);
            (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => {
                if (node?.text === 'rows') { return 'List<Dictionary<string, object>>'; }
                if (node?.text === 'dictVal') { return 'Dictionary<string, object>'; }
                return undefined;
            };
            const out = t.transpileCSharpByPath (file).content;
            expect (out).toContain ('this.consume(rows)');
            expect (out).not.toContain ('new List<object>(rows)');
            expect (out).toContain ('this.consume((dictVal == null ? null : new List<object>(dictVal.Values)))');
        } finally {
            fs.rmSync (dir, { recursive: true, force: true });
        }
    });

    test ('IReadOnlyList<object> and List<Dictionary<string, object>> emit native Count and loop-bounded indexer', () => {
        const ts =
            'class sample {\n' +
            '    f (rows: any[]) {\n' +
            '        for (let i = 0; i < rows.length; i++) {\n' +
            '            const x = rows[i];\n' +
            '            if (x) { return x; }\n' +
            '        }\n' +
            '        return undefined;\n' +
            '    }\n' +
            '}\n';
        for (const receiverType of [ 'IReadOnlyList<object>', 'List<Dictionary<string, object>>' ]) {
            const t = new Transpiler (baseConfig);
            (t.csharpTranspiler as any).csharpLengthReceiverType = (node) => (node?.text === 'rows') ? receiverType : undefined;
            (t.csharpTranspiler as any).csharpListIndexReadTypes = (node) => {
                if (node?.expression?.text === 'rows' && node?.argumentExpression?.text === 'i') {
                    return { receiver: receiverType, index: 'int' };
                }
                return undefined;
            };
            const out = t.transpileCSharp (ts).content;
            expect (out).toContain ('(rows?.Count ?? 0)');
            expect (out).toContain ('rows[i]');
            expect (out).not.toContain ('getValue(rows');
        }
    });

    test ('IReadOnlyList<object> and List<Dictionary<string, object>> emit guarded list indexer, not dictionary ContainsKey', () => {
        const ts =
            'class sample {\n' +
            '    f (rows: any[], n: number) {\n' +
            '        for (let i = 0; i < n; i++) {\n' +
            '            const x = rows[i];\n' +
            '            if (x) { return x; }\n' +
            '        }\n' +
            '        return undefined;\n' +
            '    }\n' +
            '}\n';
        for (const receiverType of [ 'IReadOnlyList<object>', 'List<Dictionary<string, object>>' ]) {
            const t = new Transpiler (baseConfig);
            (t.csharpTranspiler as any).csharpPrintedLocalType = (node) => {
                if (node?.text === 'rows') { return receiverType; }
                if (node?.text === 'i') { return 'int'; }
                return undefined;
            };
            const out = t.transpileCSharp (ts).content;
            expect (out).toContain ('(rows != null && i < rows.Count ? rows[i] : null)');
            expect (out).not.toContain ('ContainsKey');
            expect (out).not.toContain ('getValue(rows');
        }
    });

    test ('coreArgTypes rewrites IList<object> parameter to IReadOnlyList<object>', () => {
        const ts =
            'type Dict = { [key: string]: any };\n' +
            'class sample {\n' +
            '    parseItems (items: Dict[]) {\n' +
            '        return items.length;\n' +
            '    }\n' +
            '    run () {\n' +
            '        return this.parseItems ([]);\n' +
            '    }\n' +
            '}\n';
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h131c02-param-'));
        const srcDir = path.join (dir, 'ts', 'src');
        fs.mkdirSync (srcDir, { recursive: true });
        const file = path.join (srcDir, 'sample.ts');
        fs.writeFileSync (file, ts);
        try {
            const cfg = {
                'verbose': false,
                'csharp': {
                    'parser': { 'NUM_LINES_END_FILE': 0 },
                    'coreArgTypes': { 'parseItems': { 0: 'IReadOnlyList<object>' } },
                },
            };
            const t = new Transpiler (cfg);
            const out = t.transpileCSharpByPath (file).content;
            expect (out).toContain ('parseItems(IReadOnlyList<object> items)');
        } finally {
            fs.rmSync (dir, { recursive: true, force: true });
        }
    });
});
