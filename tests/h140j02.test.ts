import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

const transpileTestTree = (files: Record<string, string>, entry: string, setup?: (printer: any) => void): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h140j02-'));
    try {
        for (const [ rel, body ] of Object.entries(files)) {
            const full = path.join(dir, rel);
            fs.mkdirSync(path.dirname(full), { recursive: true });
            fs.writeFileSync(full, body, 'utf8');
        }
        const t = new Transpiler({
            verbose: false,
            java: {
                parser: { NUM_LINES_END_FILE: 0 },
            },
        });
        const printer = (t as any).javaTranspiler;
        printer.javaTestTierTypedPromises = true;
        if (setup !== undefined) { setup(printer); }
        return t.transpileJavaByPath(path.join(dir, entry)).content;
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
};

describe('h140-J02 Java test-tier exchange dispatch', () => {
    test('const string-literal exchange[method](...) emits direct typed call with full arity, while non-const stays dynamic', () => {
        const typesSrc =
            'export type Int = number | undefined;\n' +
            'export type Dict = { [key: string]: any };\n';
        const baseSrc =
            'import { Int, Dict } from "./types.js";\n' +
            'export class Exchange {\n' +
            '    // METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT\n' +
            '    _marker () {}\n' +
            '    async watchLiquidations (symbol: string, since: Int = undefined, limit: Int = undefined, params: Dict = {}): Promise<any[]> { return []; }\n' +
            '}\n';
        const testSrc =
            'import { Exchange } from "../../../base/Exchange.js";\n' +
            'async function testConstDispatch (exchange: Exchange, symbol: string) {\n' +
            '    const method = "watchLiquidations";\n' +
            '    const res = await exchange[method] (symbol);\n' +
            '    return res;\n' +
            '}\n' +
            'async function testVarDispatch (exchange: Exchange, symbol: string, dynamicName: string) {\n' +
            '    let method = "watchLiquidations";\n' +
            '    method = dynamicName;\n' +
            '    const res = await exchange[method] (symbol);\n' +
            '    return res;\n' +
            '}\n' +
            'export { testConstDispatch, testVarDispatch };\n';
        const out = transpileTestTree({
            'ts/src/base/types.ts': typesSrc,
            'ts/src/base/Exchange.ts': baseSrc,
            'ts/src/pro/test/Exchange/test.watchLiquidations.ts': testSrc,
        }, 'ts/src/pro/test/Exchange/test.watchLiquidations.ts');
        expect(out).toContain('exchange.watchLiquidations(symbol, (Long) null, (Long) null, new java.util.HashMap<String, Object>() {{}})');
        expect(out).toContain('Helpers.callDynamically(exchange, method, new Object[] { symbol })');
    });

    test('test-tier fixed List<String> argument converts proven String array literal and keeps untyped array as Object list', () => {
        const typesSrc =
            'export type Int = number | undefined;\n' +
            'export type Dict = { [key: string]: any };\n';
        const baseSrc =
            'import { Int, Dict } from "./types.js";\n' +
            'export class Exchange {\n' +
            '    // METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT\n' +
            '    _marker () {}\n' +
            '    async watchLiquidationsForSymbols (symbols: string[], since: Int = undefined, limit: Int = undefined, params: Dict = {}): Promise<any[]> { return []; }\n' +
            '}\n';
        const testSrc =
            'import { Exchange } from "../../../base/Exchange.js";\n' +
            'async function testTypedList (exchange: Exchange, symbol: string, raw: any) {\n' +
            '    const a = await exchange.watchLiquidationsForSymbols ([ symbol ]);\n' +
            '    const b = await exchange.watchLiquidationsForSymbols ([ raw ]);\n' +
            '    return [ a, b ];\n' +
            '}\n' +
            'export default testTypedList;\n';
        const out = transpileTestTree({
            'ts/src/base/types.ts': typesSrc,
            'ts/src/base/Exchange.ts': baseSrc,
            'ts/src/pro/test/Exchange/test.watchLiquidationsForSymbols.ts': testSrc,
        }, 'ts/src/pro/test/Exchange/test.watchLiquidationsForSymbols.ts');
        expect(out).toContain('exchange.watchLiquidationsForSymbols(new java.util.ArrayList<String>(java.util.Arrays.asList(symbol)), (Long) null, (Long) null, new java.util.HashMap<String, Object>() {{}})');
        expect(out).toContain('exchange.watchLiquidationsForSymbols(new java.util.ArrayList<Object>(java.util.Arrays.asList(raw)), (Long) null, (Long) null, new java.util.HashMap<String, Object>() {{}})');
    });

    test('private test helper optional Str parameter types as String when all callers pass String, and stays Object when a caller passes any', () => {
        const testSrc =
            'type Str = string | undefined;\n' +
            'async function cancelTyped (orderId: Str = undefined) { return orderId; }\n' +
            'async function cancelUntyped (orderId: Str = undefined) { return orderId; }\n' +
            'async function testEntry (id: string, raw: any) {\n' +
            '    await cancelTyped (id);\n' +
            '    await cancelTyped (undefined);\n' +
            '    await cancelUntyped (raw);\n' +
            '    return true;\n' +
            '}\n' +
            'export default testEntry;\n';
        const out = transpileTestTree({
            'ts/src/test/Exchange/test.sample.ts': testSrc,
        }, 'ts/src/test/Exchange/test.sample.ts');
        expect(out).toContain('public java.util.concurrent.CompletableFuture<Object> cancelTyped(String orderId)');
        expect(out).toContain('public java.util.concurrent.CompletableFuture<Object> cancelUntyped(Object orderId)');
    });

    test('async test helper honors javaNativeReturnType when javaTestTierTypedPromises is enabled', () => {
        const testSrc =
            'async function makeOrder (x: any) { return x; }\n' +
            'export default makeOrder;\n';
        const out = transpileTestTree({
            'ts/src/test/Exchange/test.sample.ts': testSrc,
        }, 'ts/src/test/Exchange/test.sample.ts', (printer) => {
            const up = printer.javaNativeReturnType.bind(printer);
            printer.javaNativeReturnType = (node: any) => (node?.name?.text === 'makeOrder' ? 'java.util.concurrent.CompletableFuture<io.github.ccxt.types.Order>' : up(node));
        });
        expect(out).toContain('public java.util.concurrent.CompletableFuture<io.github.ccxt.types.Order> makeOrder(');
    });

    test('test-tier Order/LedgerEntry id read and declared List index read emit native typed access without Object cast', () => {
        const testSrc =
            'function readIds (order: any, items: any[], raw: any) {\n' +
            '    const a = order["id"];\n' +
            '    const b = raw["id"];\n' +
            '    const first = items[0];\n' +
            '    return [ a, b, first ];\n' +
            '}\n' +
            'export default readIds;\n';
        const out = transpileTestTree({
            'ts/src/test/Exchange/test.sample.ts': testSrc,
        }, 'ts/src/test/Exchange/test.sample.ts', (printer) => {
            const upParam = printer.javaNativeParameterType.bind(printer);
            printer.javaNativeParameterType = (node: any) => {
                if (node?.name?.text === 'order') { return 'io.github.ccxt.types.Order'; }
                if (node?.name?.text === 'items') { return 'java.util.List<String>'; }
                return upParam(node);
            };
        });
        expect(out).toContain('(order == null ? null : order.id)');
        expect(out).toContain('Helpers.GetValue(raw, "id")');
        expect(out).toContain('(items == null || 0 >= items.size() ? null : items.get(0))');
    });

    test('test-tier Exchange parameter passes to Exchange slot without cast while untyped parameter keeps cast', () => {
        const testSrc =
            'function target (exchange: any) { return exchange; }\n' +
            'function callerTyped (exchange: any) { return target (exchange); }\n' +
            'function callerUntyped (raw: any) { return target (raw); }\n' +
            'export default callerTyped;\n';
        const out = transpileTestTree({
            'ts/src/test/Exchange/test.sample.ts': testSrc,
        }, 'ts/src/test/Exchange/test.sample.ts', (printer) => {
            const upParam = printer.javaNativeParameterType.bind(printer);
            printer.javaNativeParameterType = (node: any) => {
                const fn = node?.parent?.name?.text;
                if ((fn === 'target' || fn === 'callerTyped') && node?.name?.text === 'exchange') { return 'Exchange'; }
                return upParam(node);
            };
        });
        expect(out).toContain('return target(exchange);');
        expect(out).toContain('return target((Exchange) (raw));');
    });
});
