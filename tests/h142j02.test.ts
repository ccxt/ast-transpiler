import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

const transpileTestTree = (files: Record<string, string>, entry: string, setup?: (printer: any) => void): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h142j02-'));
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

describe('h142-J02 Java test-tier closed-list exchange dispatch', () => {
    test('singular and plural SharedExchangeSurface closed-list dynamic calls emit concrete typed switch dispatch', () => {
        const testSrc =
            'async function fetchOrder (exchange: any, symbol: string, orderId: string) {\n' +
            '    const originalId = orderId;\n' +
            '    const sinceTime = 1000;\n' +
            '    const methods_singular = [ "fetchOrder", "fetchOpenOrder", "fetchClosedOrder", "fetchCanceledOrder" ];\n' +
            '    for (let i = 0; i < methods_singular.length; i++) {\n' +
            '        const singularFetchName = methods_singular[i];\n' +
            '        const currentOrder = await exchange[singularFetchName] (originalId, symbol);\n' +
            '        if (currentOrder !== undefined) { return currentOrder; }\n' +
            '    }\n' +
            '    const methods_plural = [ "fetchOrders", "fetchOpenOrders", "fetchClosedOrders", "fetchCanceledOrders" ];\n' +
            '    for (let i = 0; i < methods_plural.length; i++) {\n' +
            '        const pluralFetchName = methods_plural[i];\n' +
            '        const ordersRaw = await exchange[pluralFetchName] (symbol, sinceTime);\n' +
            '        if (ordersRaw !== undefined) { return ordersRaw; }\n' +
            '    }\n' +
            '    return undefined;\n' +
            '}\n' +
            'export { fetchOrder };\n';
        const out = transpileTestTree({
            'ts/src/test/Exchange/base/test.sharedMethods.ts': testSrc,
        }, 'ts/src/test/Exchange/base/test.sharedMethods.ts', (printer) => {
            printer.javaDeclaredLocalTypeResolver = (decl: any) => {
                const n = decl?.name?.text;
                if (n === 'originalId' || n === 'singularFetchName' || n === 'pluralFetchName') { return 'String'; }
                if (n === 'sinceTime') { return 'Long'; }
                return undefined;
            };
        });
        expect(out).not.toContain('callDynamically');
        expect(out).toContain('switch (singularFetchName)');
        expect(out).toContain('case "fetchOrder" -> exchange.fetchOrder(originalId, symbol, new java.util.HashMap<String, Object>());');
        expect(out).toContain('case "fetchOpenOrder" -> exchange.fetchOpenOrder(originalId, symbol, new java.util.HashMap<String, Object>());');
        expect(out).toContain('case "fetchClosedOrder" -> exchange.fetchClosedOrder(originalId, symbol, new java.util.HashMap<String, Object>());');
        expect(out).toContain('case "fetchCanceledOrder" -> exchange.fetchCanceledOrder(originalId, symbol, new java.util.HashMap<String, Object>());');
        expect(out).toContain('switch (pluralFetchName)');
        expect(out).toContain('case "fetchOrders" -> exchange.fetchOrders(symbol, sinceTime, null, new java.util.HashMap<String, Object>());');
        expect(out).toContain('case "fetchOpenOrders" -> exchange.fetchOpenOrders(symbol, sinceTime, null, new java.util.HashMap<String, Object>());');
        expect(out).toContain('case "fetchClosedOrders" -> exchange.fetchClosedOrders(symbol, sinceTime, null, new java.util.HashMap<String, Object>());');
        expect(out).toContain('case "fetchCanceledOrders" -> exchange.fetchCanceledOrders(symbol, sinceTime, null, new java.util.HashMap<String, Object>());');
        expect(out).toContain('case null, default -> throw new RuntimeException("Method not found: " + singularFetchName + " on " + exchange.getClass().getName());');
    });

    test('negative: mutated list, unknown method, untyped arg, untyped key, mixed incompatible signatures, and non-exchange receiver keep callDynamically', () => {
        const testSrc =
            'async function negativeCases (exchange: any, other: any, symbol: string, orderId: string, raw: any) {\n' +
            '    const mutated = [ "fetchOrder" ];\n' +
            '    mutated.push ("fetchOpenOrder");\n' +
            '    const n1 = mutated[0];\n' +
            '    const r1 = await exchange[n1] (orderId, symbol);\n' +
            '    const unknown = [ "fetchOrder", "nonExistentMethod" ];\n' +
            '    const n2 = unknown[0];\n' +
            '    const r2 = await exchange[n2] (orderId, symbol);\n' +
            '    const okList = [ "fetchOrder", "fetchOpenOrder" ];\n' +
            '    const n3 = okList[0];\n' +
            '    const r3 = await exchange[n3] (raw, symbol);\n' +
            '    const mixed = [ "fetchOrder", "fetchOrders" ];\n' +
            '    const n4 = mixed[0];\n' +
            '    const r4 = await exchange[n4] (orderId, symbol);\n' +
            '    const n5 = okList[0];\n' +
            '    const r5 = await other[n5] (orderId, symbol);\n' +
            '    let reassignedList = [ "fetchOrder" ];\n' +
            '    reassignedList = [ "fetchOpenOrder" ];\n' +
            '    const n6 = reassignedList[0];\n' +
            '    const r6 = await exchange[n6] (orderId, symbol);\n' +
            '    const n7 = okList[0];\n' +
            '    const r7 = await exchange[n7] (orderId, symbol);\n' +
            '    return [ r1, r2, r3, r4, r5, r6, r7 ];\n' +
            '}\n' +
            'export { negativeCases };\n';
        const out = transpileTestTree({
            'ts/src/test/Exchange/base/test.sharedMethods.ts': testSrc,
        }, 'ts/src/test/Exchange/base/test.sharedMethods.ts', (printer) => {
            printer.javaDeclaredLocalTypeResolver = (decl: any) => {
                const n = decl?.name?.text;
                if (n === 'n1' || n === 'n2' || n === 'n3' || n === 'n4' || n === 'n5' || n === 'n6') { return 'String'; }
                return undefined; // n7 stays Object-declared
            };
        });
        expect(out).toContain('Helpers.callDynamically(exchange, n1, new Object[] { orderId, symbol })');
        expect(out).toContain('Helpers.callDynamically(exchange, n2, new Object[] { orderId, symbol })');
        expect(out).toContain('Helpers.callDynamically(exchange, n3, new Object[] { raw, symbol })');
        expect(out).toContain('Helpers.callDynamically(exchange, n4, new Object[] { orderId, symbol })');
        expect(out).toContain('Helpers.callDynamically(other, n5, new Object[] { orderId, symbol })');
        expect(out).toContain('Helpers.callDynamically(exchange, n6, new Object[] { orderId, symbol })');
        expect(out).toContain('Helpers.callDynamically(exchange, n7, new Object[] { orderId, symbol })');
        expect(out).not.toContain('switch (');
    });
});
