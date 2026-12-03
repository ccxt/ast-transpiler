import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

const newJavaTranspiler = (): Transpiler => new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });

const EXCHANGE_PRELUDE =
    'type Dict = { [key: string]: any };\n' +
    'type Str = string | undefined;\n' +
    'type Strings = string[] | undefined;\n' +
    'type Num = number | undefined;\n' +
    'type Int = number | undefined;\n' +
    'function assert (cond: any, msg: any = undefined) {}\n' +
    'class Exchange {\n' +
    '    timeframes: Dict = {};\n' +
    '    milliseconds (): number { return 0; }\n' +
    '    parseTimeframe (tf: any): number { return 60; }\n' +
    '    inArray (x: any, arr: any): boolean { return false; }\n' +
    '    networkCodeToId (code: string, currencyCode?: Str): Str { return code; }\n' +
    '    networkIdToCode (id: string, currencyCode?: Str): Str { return id; }\n' +
    '    safeNumber (obj: any, key: any, def?: Num): Num { return def; }\n' +
    '    async fetchOHLCV (symbol: string, timeframe: string = "1m", since: Int = undefined, limit: Int = undefined, params: Dict = {}): Promise<any> { return []; }\n' +
    '    async fetchTickers (symbols: string[] | undefined = undefined, params: Dict = {}): Promise<any> { return {}; }\n' +
    '}\n';

function transpileTestFixture(files: Record<string, string>, entry: string): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h131j01-'));
    try {
        for (const [rel, body] of Object.entries(files)) {
            const full = path.join(root, rel);
            fs.mkdirSync(path.dirname(full), { recursive: true });
            fs.writeFileSync(full, body, 'utf8');
        }
        const transpiler = newJavaTranspiler();
        return transpiler.transpileJavaByPath(path.join(root, entry)).content;
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
}

describe('Java Math.abs native emission', () => {
    test('Math.abs emits native Math.abs(Double.parseDouble(...)) without Helpers.mathAbs', () => {
        const t = newJavaTranspiler();
        const out = t.transpileJava('function f(x: any) { const d = Math.abs(x); return d; }').content;
        expect(out).toContain('Math.abs(Double.parseDouble(');
        expect(out).not.toContain('Helpers.mathAbs(');
    });
});

describe('Java test-tier concrete typing', () => {
    test('Object.keys(exchange.timeframes), parseTimeframe, milliseconds, and List<Long> eliminate toStringArg and toLongOrNull', () => {
        const out = transpileTestFixture({
            'ts/src/test/Exchange/test.fetchOHLCV.ts': EXCHANGE_PRELUDE +
                'async function testFetchOHLCV (exchange: Exchange, symbol: string) {\n' +
                '    const timeframeKeys = Object.keys (exchange.timeframes);\n' +
                '    let chosenTimeframeKey = "1m";\n' +
                '    if (!exchange.inArray (chosenTimeframeKey, timeframeKeys)) {\n' +
                '        chosenTimeframeKey = timeframeKeys[0];\n' +
                '    }\n' +
                '    const duration = exchange.parseTimeframe (chosenTimeframeKey);\n' +
                '    const since = exchange.milliseconds () - duration * 10 * 1000 - 1000;\n' +
                '    const limitsArray = [ undefined, 50, 25000 ];\n' +
                '    for (let j = 0; j < limitsArray.length; j++) {\n' +
                '        const limit = limitsArray[j];\n' +
                '        await exchange.fetchOHLCV (symbol, chosenTimeframeKey, since, limit);\n' +
                '    }\n' +
                '}\n',
        }, 'ts/src/test/Exchange/test.fetchOHLCV.ts');
        expect(out).toContain('java.util.List<String> timeframeKeys =');
        expect(out).toContain('String chosenTimeframeKey = "1m";');
        expect(out).toContain('int duration = exchange.parseTimeframe(chosenTimeframeKey);');
        expect(out).toContain('Long since =');
        expect(out).toContain('java.util.List<Long> limitsArray =');
        expect(out).toContain('Long limit =');
        expect(out).not.toContain('Helpers.toStringArg(');
        expect(out).not.toContain('Helpers.toLongOrNull(');
    });

    test('exchange.networkCodeToId types local String so networkIdToCode drops Helpers.toStringArg', () => {
        const out = transpileTestFixture({
            'ts/src/test/Exchange/test.afterConstruct.ts': EXCHANGE_PRELUDE +
                'function testNetworks (exchange: Exchange, code: string) {\n' +
                '    const networkIdConverted = exchange.networkCodeToId (code);\n' +
                '    const back = exchange.networkIdToCode (networkIdConverted);\n' +
                '    return back;\n' +
                '}\n',
        }, 'ts/src/test/Exchange/test.afterConstruct.ts');
        expect(out).toContain('String networkIdConverted = exchange.networkCodeToId(');
        expect(out).toContain('String back = exchange.networkIdToCode(networkIdConverted');
        expect(out).not.toContain('Helpers.toStringArg(');
    });

    test('private test full-arity types List<String> and Map<String, Object> params; exported functions keep Object... optionalArgs', () => {
        const out = transpileTestFixture({
            'ts/src/test/Exchange/test.fetchTickers.ts': EXCHANGE_PRELUDE +
                'async function testFetchTickers (exchange: Exchange, symbol: string) {\n' +
                '    await helperTickers (exchange, undefined);\n' +
                '    await helperTickers (exchange, [ symbol ], {});\n' +
                '}\n' +
                'async function helperTickers (exchange: Exchange, argSymbols: Strings, argParams: Dict = {}) {\n' +
                '    return await exchange.fetchTickers (argSymbols, argParams);\n' +
                '}\n' +
                'function exportedHelper (exchange: Exchange, hint: any = undefined) {\n' +
                '    return hint;\n' +
                '}\n' +
                'export default { testFetchTickers, exportedHelper };\n',
        }, 'ts/src/test/Exchange/test.fetchTickers.ts');
        expect(out).toContain('java.util.List<String> argSymbols');
        expect(out).toContain('java.util.Map<String, Object> argParams');
        expect(out).not.toContain('Helpers.toStringListArg(');
        expect(out).not.toContain('Helpers.toMapArg(');
        // shorthand-exported function must NOT lose optionalArgs varargs
        expect(out).toContain('exportedHelper(Object exchange, Object... optionalArgs)');
    });

    test('non-null Double locals and Math.max print natively without Helpers.mathMax', () => {
        const out = transpileTestFixture({
            'ts/src/test/Exchange/test.createOrder.ts': EXCHANGE_PRELUDE +
                'function minAmount (exchange: any, m: Dict) {\n' +
                '    const a = exchange.safeNumber (m, "min");\n' +
                '    assert (a !== undefined, "missing");\n' +
                '    return a;\n' +
                '}\n' +
                'function calcAmount (exchange: any, m: Dict, price: number, predefined: Num = undefined) {\n' +
                '    const minA = minAmount (exchange, m);\n' +
                '    const minC = minAmount (exchange, m);\n' +
                '    let finalAmount = minA;\n' +
                '    if (minC !== undefined) {\n' +
                '        finalAmount = minC / price;\n' +
                '    }\n' +
                '    if (predefined !== undefined) {\n' +
                '        finalAmount = Math.max (finalAmount, predefined);\n' +
                '    }\n' +
                '    let prec = exchange.safeNumber (m, "prec");\n' +
                '    if (prec === undefined) {\n' +
                '        prec = 1e-15;\n' +
                '    }\n' +
                '    finalAmount = finalAmount + prec;\n' +
                '    finalAmount = finalAmount * 1.1;\n' +
                '    return finalAmount;\n' +
                '}\n' +
                'function caller (exchange: any, m: Dict) {\n' +
                '    return calcAmount (exchange, m, 1.5);\n' +
                '}\n' +
                'export default caller;\n',
        }, 'ts/src/test/Exchange/test.createOrder.ts');
        expect(out).toContain('public Double minAmount(');
        expect(out).toContain('public Double calcAmount(Object exchange, Object m, Double price, Double predefined)');
        expect(out).toContain('Double finalAmount = minA;');
        expect(out).toContain('finalAmount = Math.max(finalAmount, predefined);');
        expect(out).not.toContain('Helpers.mathMax(');
    });
});
