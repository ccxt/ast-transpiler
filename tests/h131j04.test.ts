import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

const make = (enableTestTier: boolean): Transpiler => {
    const t = new Transpiler({
        verbose: false,
        java: {
            parser: { NUM_LINES_END_FILE: 0 },
        },
    });
    (t as any).javaTranspiler.javaTestTierTypedPromises = enableTestTier;
    return t;
};

const transpileTestFile = (source: string, enableTestTier = true): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h131j04-'));
    const testDir = path.join(dir, 'ts', 'src', 'test', 'Exchange');
    fs.mkdirSync(testDir, { recursive: true });
    const filePath = path.join(testDir, 'test.sample.ts');
    fs.writeFileSync(filePath, source, 'utf8');
    try {
        const t = make(enableTestTier);
        return t.transpileJavaByPath(filePath).content;
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
};

describe('h131-J04 Java test-tier native emission', () => {
    test('Promise.all over pushed and seeded future lists emits CompletableFuture.allOf when enabled', () => {
        const src =
            'class Runner {\n' +
            '    async runOne (): Promise<boolean> { return true; }\n' +
            '    async runPushed (): Promise<any> {\n' +
            '        const promises: any[] = [];\n' +
            '        promises.push (this.runOne ());\n' +
            '        const results = await Promise.all (promises);\n' +
            '        return results;\n' +
            '    }\n' +
            '    async runSeeded (): Promise<void> {\n' +
            '        const promises = [ this.runOne (), this.runOne () ];\n' +
            '        await Promise.all (promises);\n' +
            '    }\n' +
            '}\n';
        const enabled = transpileTestFile(src, true);
        expect(enabled).toContain('java.util.List<java.util.concurrent.CompletableFuture<?>> promises = new java.util.ArrayList<java.util.concurrent.CompletableFuture<?>>();');
        expect(enabled).toContain('java.util.concurrent.CompletableFuture.allOf(promises.toArray(new java.util.concurrent.CompletableFuture<?>[0]))');
        expect(enabled).not.toContain('Helpers.promiseAll');

        const disabled = transpileTestFile(src, false);
        expect(disabled).toContain('Helpers.promiseAll(promises)');
    });

    test('exchange map fields and symbols emit native keySet and size in test tier', () => {
        const src =
            'function sample (exchange: any) {\n' +
            '    const keys = Object.keys (exchange.markets);\n' +
            '    const n = exchange.symbols.length;\n' +
            '    return [ keys, n ];\n' +
            '}\n';
        const out = transpileTestFile(src, true);
        expect(out).toContain('(exchange.markets == null ? new java.util.ArrayList<Object>() : new java.util.ArrayList<Object>(exchange.markets.keySet()))');
        expect(out).toContain('(exchange.symbols == null ? 0 : exchange.symbols.size())');
        expect(out).not.toContain('Helpers.objectKeys');
        expect(out).not.toContain('Helpers.getArrayLength');
    });

    test('exchange time calls and safeNumber > 0 emit native comparison and arithmetic without duplicating calls', () => {
        const src =
            'function sample (exchange: any, entry: any) {\n' +
            '    const a = exchange.milliseconds () > 0;\n' +
            '    const b = exchange.milliseconds () - 1000;\n' +
            '    const c = exchange.safeNumber (entry, "price") > 0;\n' +
            '    return [ a, b, c ];\n' +
            '}\n';
        const out = transpileTestFile(src, true);
        expect(out).toContain('(exchange.milliseconds() > 0)');
        expect(out).toContain('(exchange.milliseconds() - 1000L)');
        expect(out).toContain('(java.util.Objects.requireNonNullElse(exchange.safeNumber(entry, "price"), 0.0) > 0)');
        expect(out).not.toContain('Helpers.isGreaterThan');
        expect(out).not.toContain('Helpers.subtract');
    });

    test('Date.now(), AsExpression safeNumber > 0, and conditional double arithmetic emit native ops', () => {
        const src =
            'function sample (exchange: any, entry: any) {\n' +
            '    const ends = Date.now () + 10000;\n' +
            '    const gt = (exchange.safeNumber (entry, "price") as number) > 0;\n' +
            '    const a = exchange.safeNumber (entry, "a", 1);\n' +
            '    const b = exchange.safeNumber (entry, "b", 2);\n' +
            '    let priceDiff = 0;\n' +
            '    priceDiff = (a > b) ? (a - b) : (b - a);\n' +
            '    const prod = priceDiff * a;\n' +
            '    return [ ends, gt, prod ];\n' +
            '}\n';
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h131j04-'));
        const testDir = path.join(dir, 'ts', 'src', 'test', 'Exchange');
        fs.mkdirSync(testDir, { recursive: true });
        const filePath = path.join(testDir, 'test.sample.ts');
        fs.writeFileSync(filePath, src, 'utf8');
        let out = '';
        try {
            const t = make(true);
            const jp = (t as any).javaTranspiler;
            jp.javaDeclaredLocalTypeResolver = (decl: any) => {
                const n = decl?.name?.text;
                return (n === 'a' || n === 'b' || n === 'priceDiff') ? 'Double' : undefined;
            };
            out = t.transpileJavaByPath(filePath).content;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
        expect(out).toContain('(System.currentTimeMillis() + 10000L)');
        expect(out).toContain('(java.util.Objects.requireNonNullElse(exchange.safeNumber(entry, "price"), 0.0) > 0)');
        expect(out).toContain('(priceDiff * a)');
        expect(out).not.toContain('Helpers.isGreaterThan');
        expect(out).not.toContain('Helpers.subtract');
        expect(out).not.toContain('Helpers.multiply');
    });

    test('deep chained non-null Double locals and primitive int param arithmetic emit native ops', () => {
        const src =
            'function sample (exchange: any, entry: any, size: number) {\n' +
            '    const a = exchange.safeNumber (entry, "a");\n' +
            '    const b = exchange.safeNumber (entry, "b");\n' +
            '    const c = exchange.safeNumber (entry, "c");\n' +
            '    const m = exchange.safeNumber (entry, "m");\n' +
            '    if ((a !== undefined) && (b !== undefined) && (c !== undefined) && (m !== undefined)) {\n' +
            '        let diff = 0;\n' +
            '        const invA = 1 / a;\n' +
            '        const invB = 1 / b;\n' +
            '        diff = (invA > invB) ? (invA - invB) : (invB - invA);\n' +
            '        const loss = diff * c * m;\n' +
            '        const rem = m - loss;\n' +
            '        const ok = rem > 0;\n' +
            '        const gap = size - 3;\n' +
            '        return [ ok, gap ];\n' +
            '    }\n' +
            '    return [];\n' +
            '}\n';
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h131j04-'));
        const testDir = path.join(dir, 'ts', 'src', 'test', 'Exchange');
        fs.mkdirSync(testDir, { recursive: true });
        const filePath = path.join(testDir, 'test.sample.ts');
        fs.writeFileSync(filePath, src, 'utf8');
        let out = '';
        try {
            const t = make(true);
            const jp = (t as any).javaTranspiler;
            jp.javaNativeParameterType = (p: any) => p?.name?.text === 'size' ? 'int' : undefined;
            jp.javaDeclaredLocalTypeResolver = (decl: any) => {
                const n = decl?.name?.text;
                return ['a', 'b', 'c', 'm', 'diff', 'invA', 'invB', 'loss', 'rem'].includes(n) ? 'Double' : undefined;
            };
            out = t.transpileJavaByPath(filePath).content;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
        expect(out).not.toContain('Helpers.subtract');
        expect(out).not.toContain('Helpers.isGreaterThan');
        expect(out).not.toContain('Helpers.multiply');
        expect(out).toContain('(m - loss)');
        expect(out).toContain('rem > 0');
        expect(out).toContain('size) - 3L)');
    });

    test('untyped Object operands keep helpers in test tier (negative)', () => {
        const src =
            'function sample (a: any, b: any) {\n' +
            '    const x = a > b;\n' +
            '    const y = a - b;\n' +
            '    const z = Object.keys (a);\n' +
            '    const len = a.length;\n' +
            '    return [ x, y, z, len ];\n' +
            '}\n';
        const out = transpileTestFile(src, true);
        expect(out).toContain('Helpers.isGreaterThan(a, b)');
        expect(out).toContain('Helpers.subtract(a, b)');
        expect(out).toContain('Helpers.objectKeys(a)');
        expect(out).toContain('Helpers.getArrayLength(a)');
    });
});
