import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import path from 'path';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

describe('java test-tier typed Map receivers for native inOp', () => {
    const TMP = path.join(__dirname, 'files', 'tmp-h131j05');
    const HELPERS_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'tests.helpers.ts');
    const TEST_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'Exchange', 'test.sample.ts');
    const VENUE_FIXTURE = path.join(TMP, 'ts', 'src', 'bitfake.ts');
    const helpersSource =
        'export function callMethod (testFiles: any, methodName: string, exchange: any, skippedProperties: object, args: any[]) {\n' +
        '    return testFiles;\n' +
        '}\n';
    const testSource =
        'import { callMethod } from "../tests.helpers.js";\n' +
        'class SampleTest {\n' +
        '    skippedMethods: any = {};\n' +
        '    checkedPublicTests: any = {};\n' +
        '    testFiles: any = {};\n' +
        '    checkFields (exchange: any, methodName: string) {\n' +
        '        const a = methodName in this.skippedMethods;\n' +
        '        const b = methodName in this.checkedPublicTests;\n' +
        '        const c = methodName in this.testFiles;\n' +
        '        const d = methodName in exchange.has;\n' +
        '        const e = methodName in exchange.currencies;\n' +
        '        return a && b && c && d && e;\n' +
        '    }\n' +
        '}\n' +
        'class BadFieldTest {\n' +
        '    skippedMethods: any = undefined;\n' +
        '    checkBad (methodName: string) {\n' +
        '        return methodName in this.skippedMethods;\n' +
        '    }\n' +
        '}\n' +
        'function helper (exchange: any, skippedProperties: object, entry: object, key: string | number, fallback: any) {\n' +
        '    skippedProperties = exchange.extend ({ "symbol": true }, skippedProperties);\n' +
        '    const skippedNew = exchange.deepExtend (skippedProperties, { "a": true });\n' +
        '    const sub = exchange.safeDict (entry, "total", {});\n' +
        '    const copy = exchange.extend (entry, {});\n' +
        '    const dyn = exchange.safeDict (entry, "other", fallback);\n' +
        '    if ("networks" in skippedProperties) { return true; }\n' +
        '    if (key in skippedProperties) { return true; }\n' +
        '    for (let i = 0; i < 3; i++) {\n' +
        '        if (i in skippedProperties) { continue; }\n' +
        '    }\n' +
        '    if ("k" in sub) { return true; }\n' +
        '    if (key in copy) { return true; }\n' +
        '    if ("k" in entry) { return true; }\n' +
        '    if ("k" in dyn) { return true; }\n' +
        '    return take (exchange, skippedNew) && take (exchange, undefined);\n' +
        '}\n' +
        'function take (exchange: any, skippedProperties: any) {\n' +
        '    return "x" in skippedProperties;\n' +
        '}\n' +
        'function dispatch (files: any, exchange: any, dynSkips: any, args: any[]) {\n' +
        '    return callMethod (files, "m", exchange, dynSkips, args);\n' +
        '}\n';
    const venueSource =
        'class bitfake {\n' +
        '    check (skippedProperties: object) {\n' +
        '        return "networks" in skippedProperties;\n' +
        '    }\n' +
        '}\n';

    let testOut: string;
    let venueOut: string;

    beforeAll(() => {
        fs.mkdirSync(path.dirname(TEST_FIXTURE), { recursive: true });
        fs.mkdirSync(path.dirname(VENUE_FIXTURE), { recursive: true });
        fs.writeFileSync(HELPERS_FIXTURE, helpersSource);
        fs.writeFileSync(TEST_FIXTURE, testSource);
        fs.writeFileSync(VENUE_FIXTURE, venueSource);
        const t = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });
        testOut = t.transpileJavaByPath(TEST_FIXTURE).content;
        venueOut = t.transpileJavaByPath(VENUE_FIXTURE).content;
    });

    afterAll(() => {
        fs.rmSync(TMP, { recursive: true, force: true });
    });

    test('test-tier skippedProperties types as Map and emits native containsKey for string, union, and counter keys', () => {
        expect(testOut).toContain('java.util.Map<String, Object> skippedProperties');
        expect(testOut).toContain('(skippedProperties != null && skippedProperties.containsKey("networks"))');
        expect(testOut).toContain('(skippedProperties != null && key != null && skippedProperties.containsKey(key))');
        expect(testOut).toContain('(skippedProperties != null && skippedProperties.containsKey(i))');
        expect(testOut).not.toContain('Helpers.inOp(skippedProperties');
    });

    test('test-tier exchange.extend/deepExtend/safeDict({},) type as Map and pass bare without casts', () => {
        expect(testOut).toContain('skippedProperties = exchange.extend(');
        expect(testOut).not.toContain('(java.util.Map<String, Object>) (exchange.extend');
        expect(testOut).toContain('java.util.Map<String, Object> skippedNew = exchange.deepExtend(');
        expect(testOut).toContain('java.util.Map<String, Object> sub = exchange.safeDict(');
        expect(testOut).toContain('java.util.Map<String, Object> copy = exchange.extend(');
        expect(testOut).toContain('(sub != null && sub.containsKey("k"))');
        expect(testOut).toContain('(copy != null && key != null && copy.containsKey(key))');
        expect(testOut).toContain('take(exchange, skippedNew)');
        expect(testOut).toContain('take(exchange, null)');
        expect(testOut).not.toContain('(java.util.Map<String, Object>) (skippedNew)');
        expect(testOut).not.toContain('(java.util.Map<String, Object>) (null)');
    });

    test('test-tier map fields on this and exchange emit native containsKey', () => {
        expect(testOut).toContain('(this.skippedMethods != null && this.skippedMethods.containsKey(methodName))');
        expect(testOut).toContain('(this.checkedPublicTests != null && this.checkedPublicTests.containsKey(methodName))');
        expect(testOut).toContain('(this.testFiles != null && this.testFiles.containsKey(methodName))');
        expect(testOut).toContain('(exchange.has != null && exchange.has.containsKey(methodName))');
        expect(testOut).toContain('(exchange.currencies != null && exchange.currencies.containsKey(methodName))');
    });

    test('unproven receivers, tests.helpers.ts shims, and non-test-tier files keep Helpers.inOp / Object', () => {
        expect(testOut).toContain('Helpers.inOp(entry, "k")');
        expect(testOut).toContain('Helpers.inOp(dyn, "k")');
        expect(testOut).toContain('return Helpers.inOp(this.skippedMethods, methodName);');
        expect(testOut).toContain('callMethod(files, "m", exchange, dynSkips, args)');
        expect(testOut).not.toContain('(java.util.Map<String, Object>) (dynSkips)');
        expect(venueOut).toContain('Object skippedProperties');
        expect(venueOut).toContain('Helpers.inOp(skippedProperties, "networks")');
    });
});
