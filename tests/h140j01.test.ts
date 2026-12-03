import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

const make = (enableTestTier: boolean, declared?: Record<string, string>): Transpiler => {
    const t = new Transpiler({
        verbose: false,
        java: {
            parser: { NUM_LINES_END_FILE: 0 },
        },
    });
    const printer: any = (t as any).javaTranspiler;
    printer.javaTestTierTypedPromises = enableTestTier;
    if (declared) {
        printer.javaDeclaredLocalTypeResolver = (decl: any) => declared[decl?.name?.text];
    }
    return t;
};

const transpileTestFile = (source: string, enableTestTier = true, declared?: Record<string, string>): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h140j01-'));
    const testDir = path.join(dir, 'ts', 'src', 'test', 'Exchange');
    fs.mkdirSync(testDir, { recursive: true });
    const filePath = path.join(testDir, 'test.sample.ts');
    fs.writeFileSync(filePath, source, 'utf8');
    try {
        const t = make(enableTestTier, declared);
        return t.transpileJavaByPath(filePath).content;
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
};

describe('h140-J01 Java test-tier native comparisons, objectValues, and map writes', () => {
    test('non-null and nullable <= / >= over typed test-tier numerics emit native comparisons', () => {
        const src =
            'function sample (exchange: any, a: number, b: number) {\n' +
            '    const diff = Math.abs (a - b);\n' +
            '    const c1 = diff >= 500;\n' +
            '    const dec = exchange.precisionFromString ("0.01");\n' +
            '    const c2 = dec >= 0;\n' +
            '    const p = exchange.parseNumber ("0");\n' +
            '    const c3 = (p !== undefined) && (p <= 0) && (p >= 0);\n' +
            '    const q = exchange.safeInteger (exchange, "ts");\n' +
            '    const c4 = q <= 100;\n' +
            '    const c5 = q >= 100;\n' +
            '    return [ c1, c2, c3, c4, c5 ];\n' +
            '}\n';
        const out = transpileTestFile(src, true, { diff: 'Double', dec: 'int', p: 'Double', q: 'Long' });
        expect(out).toContain('(diff >= 500)');
        expect(out).toContain('(dec >= 0)');
        expect(out).toContain('(p <= 0)');
        expect(out).toContain('(p >= 0)');
        expect(out).toContain('(q == null || q <= 100)');
        expect(out).toContain('(q != null && q >= 100)');
        expect(out).not.toContain('Helpers.isLessThanOrEqual');
        expect(out).not.toContain('Helpers.isGreaterThanOrEqual');

        const disabled = transpileTestFile(src, false, { diff: 'Double', dec: 'int', p: 'Double', q: 'Long' });
        expect(disabled).toContain('Helpers.isGreaterThanOrEqual(diff, 500)');
    });

    test('untyped Object comparison keeps helper (negative)', () => {
        const src =
            'function sample (x: any) {\n' +
            '    return (x <= 0) && (x >= 0);\n' +
            '}\n';
        const out = transpileTestFile(src, true);
        expect(out).toContain('Helpers.isLessThanOrEqual(x, 0)');
        expect(out).toContain('Helpers.isGreaterThanOrEqual(x, 0)');
    });

    test('Object.values over exchange map fields, declared maps (incl. reassigned), and declared lists emits natively', () => {
        const src =
            'function sample (exchange: any) {\n' +
            '    const v1 = Object.values (exchange.markets);\n' +
            '    let resp: any = {};\n' +
            '    resp = exchange.extend (resp, {});\n' +
            '    const v2 = Object.values (resp);\n' +
            '    const mkts: any = [];\n' +
            '    const v3 = Object.values (mkts);\n' +
            '    return [ v1, v2, v3 ];\n' +
            '}\n';
        const out = transpileTestFile(src, true, { resp: 'java.util.Map<String, Object>', mkts: 'java.util.List<Object>' });
        expect(out).toContain('(exchange.markets == null ? new java.util.ArrayList<Object>() : new java.util.ArrayList<Object>(exchange.markets.values()))');
        expect(out).toContain('(resp == null ? new java.util.ArrayList<Object>() : new java.util.ArrayList<Object>(resp.values()))');
        expect(out).toContain('(mkts == null ? new java.util.ArrayList<Object>() : new java.util.ArrayList<Object>(mkts))');
        expect(out).not.toContain('Helpers.objectValues');
    });

    test('Object.values over untyped Object keeps helper (negative)', () => {
        const src =
            'function sample (x: any) {\n' +
            '    return Object.values (x);\n' +
            '}\n';
        const out = transpileTestFile(src, true);
        expect(out).toContain('Helpers.objectValues(x)');
    });

    test('test-tier exchange.options, this.checkedPublicTests, and plain reassigned map writes emit native put/remove', () => {
        const src =
            'class Runner {\n' +
            '    checkedPublicTests: any = {};\n' +
            '    run (exchange: any, methodName: string, extra: any) {\n' +
            '        exchange.options["defaultType"] = "spot";\n' +
            '        exchange.options["defaultType"] = undefined;\n' +
            '        this.checkedPublicTests[methodName] = true;\n' +
            '        let finalSkips: any = {};\n' +
            '        finalSkips = exchange.deepExtend (finalSkips, extra);\n' +
            '        finalSkips["datetime"] = finalSkips["timestamp"];\n' +
            '        return finalSkips;\n' +
            '    }\n' +
            '}\n';
        const out = transpileTestFile(src, true, { finalSkips: 'java.util.Map<String, Object>' });
        expect(out).toContain('exchange.options.put("defaultType", "spot");');
        expect(out).toContain('exchange.options.remove("defaultType");');
        expect(out).toContain('this.checkedPublicTests.put(methodName, true);');
        expect(out).toContain('finalSkips.put("datetime",');
        expect(out).not.toContain('Helpers.addElementToObject');
    });

    test('exchange.options write with nullable expression or untyped target keeps helper (negative)', () => {
        const src =
            'function sample (exchange: any, unknownVal: any, target: any) {\n' +
            '    exchange.options["k"] = unknownVal;\n' +
            '    target["k"] = "v";\n' +
            '}\n';
        const out = transpileTestFile(src, true);
        expect(out).toContain('Helpers.addElementToObject(exchange.options, "k", unknownVal);');
        expect(out).toContain('Helpers.addElementToObject(target, "k", "v");');
    });
});
