import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import path from 'path';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

describe('java test-tier native boolean conditions, locals, returns, and optional bool overloads', () => {
    const TMP = path.join(__dirname, 'files', 'tmp-h140j05');
    const HELPERS_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'tests.helpers.ts');
    const SHARED_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'Exchange', 'base', 'test.sharedMethods.ts');
    const TEST_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'Exchange', 'test.sample.ts');
    const VENUE_FIXTURE = path.join(TMP, 'ts', 'src', 'bitfake.ts');
    const helpersSource =
        'export function isSync () { return false; }\n' +
        'export function getCliArgValue (opt: string) { return false; }\n' +
        'export function isNullValue (v: any) { return v === null; }\n' +
        'export function ioFileExists (p: string) { return false; }\n';
    const sharedSource =
        'export function isTemporaryFailure (e: any) { return (e instanceof Error) && (!(e instanceof TypeError)); }\n' +
        'export function tickerExceptionNeedsOhlcv (ex: any, exchange: any, ticker: any): boolean {\n' +
        '    if (ticker !== undefined) { return true; }\n' +
        '    return false;\n' +
        '}\n' +
        'export function assertStrict (exchange: any, strictCheck: boolean) {\n' +
        '    return strictCheck ? 1 : 2;\n' +
        '}\n' +
        'export function assertBox (exchange: any, entry: any, key: any = "timestamp", allowNull: boolean = true) {\n' +
        '    if (Number.isInteger (key)) { return; }\n' +
        '    if (entry !== undefined || allowNull) { return; }\n' +
        '}\n' +
        'export default { isTemporaryFailure, tickerExceptionNeedsOhlcv, assertStrict, assertBox };\n';
    const testSource =
        'import { isSync, getCliArgValue, isNullValue, ioFileExists } from "../tests.helpers.js";\n' +
        'import testSharedMethods from "./base/test.sharedMethods.js";\n' +
        'class SampleTest {\n' +
        '    wsTests: boolean = false;\n' +
        '    rawFlag: any = false;\n' +
        '    async probe (flag: boolean) {\n' +
        '        let ret: boolean | undefined = undefined;\n' +
        '        if (flag) { ret = true; return ret; }\n' +
        '        return false;\n' +
        '    }\n' +
        '    async check (exchange: any, method: string, entry: any, e: any, fallback: any) {\n' +
        '        const a = getCliArgValue ("--a") || getCliArgValue ("--b");\n' +
        '        const exists = ioFileExists ("f");\n' +
        '        const disabled = exchange.safeBool (entry, "disabled", false);\n' +
        '        const awaited = await this.probe (true);\n' +
        '        if (!isSync () && this.wsTests && exchange.alias && ioFileExists ("f")) {\n' +
        '            if (isNullValue (entry) && exists && disabled && !awaited) { return false; }\n' +
        '        }\n' +
        '        if (exchange.inArray (method, []) && exchange.isDictionary (entry) && !exchange.isEmptyString (method) && exchange.isTickPrecision ()) {\n' +
        '            if (exchange.safeBool (entry, "ok", false) && !testSharedMethods.isTemporaryFailure (e)) {\n' +
        '                if (testSharedMethods.tickerExceptionNeedsOhlcv (e, exchange, entry) && !(method.toString ().includes ("BidsAsks"))) {\n' +
        '                    return a;\n' +
        '                }\n' +
        '            }\n' +
        '        }\n' +
        '        if (this.rawFlag) { return true; }\n' +
        '        if (exchange.safeBool (entry, "x", fallback)) { return true; }\n' +
        '        if (entry) { return true; }\n' +
        '        return false;\n' +
        '    }\n' +
        '}\n';
    const venueSource =
        'class bitfake {\n' +
        '    check (entry: any) {\n' +
        '        if (Number.isInteger (entry)) { return true; }\n' +
        '        if (entry) { return true; }\n' +
        '        return false;\n' +
        '    }\n' +
        '}\n';

    let sharedOut: string;
    let testOut: string;
    let venueOut: string;

    beforeAll(() => {
        fs.mkdirSync(path.dirname(SHARED_FIXTURE), { recursive: true });
        fs.mkdirSync(path.dirname(VENUE_FIXTURE), { recursive: true });
        fs.writeFileSync(HELPERS_FIXTURE, helpersSource);
        fs.writeFileSync(SHARED_FIXTURE, sharedSource);
        fs.writeFileSync(TEST_FIXTURE, testSource);
        fs.writeFileSync(VENUE_FIXTURE, venueSource);
        const t = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });
        sharedOut = t.transpileJavaByPath(SHARED_FIXTURE).content;
        testOut = t.transpileJavaByPath(TEST_FIXTURE).content;
        venueOut = t.transpileJavaByPath(VENUE_FIXTURE).content;
    });

    afterAll(() => {
        fs.rmSync(TMP, { recursive: true, force: true });
    });

    test('test-tier BaseTest calls, boolean fields, exchange bool calls, TestSharedMethods calls, locals, and string includes drop Helpers.isTrue', () => {
        expect(testOut).toContain('public java.util.concurrent.CompletableFuture<Boolean> probe(boolean flag)');
        expect(testOut).toContain('boolean exists = ioFileExists("f");');
        expect(testOut).toContain('Boolean disabled = exchange.safeBool(entry, "disabled", false);');
        expect(testOut).toContain('Boolean awaited = (this.probe(true)).join();');
        expect(testOut).toContain('getCliArgValue("--a") || getCliArgValue("--b")');
        expect(testOut).toContain('if (!isSync() && this.wsTests && exchange.alias && ioFileExists("f"))');
        // H141-J03 lowers isNullValue(entry) to java.util.Objects.equals(entry, null)
        expect(testOut).toContain('if (java.util.Objects.equals(entry, null) && exists && Boolean.TRUE.equals(disabled) && !Boolean.TRUE.equals(awaited))');
        expect(testOut).toContain('if (exchange.inArray(method, new java.util.ArrayList<Object>(java.util.Arrays.asList())) && exchange.isDictionary(entry) && !Boolean.TRUE.equals(exchange.isEmptyString(method)) && Boolean.TRUE.equals(exchange.isTickPrecision()))');
        expect(testOut).toContain('if (Boolean.TRUE.equals(exchange.safeBool(entry, "ok", false)) && !testSharedMethods.isTemporaryFailure(e))');
        expect(testOut).toContain('if (testSharedMethods.tickerExceptionNeedsOhlcv(e, exchange, entry) && !String.valueOf(method).contains("BidsAsks"))');
    });

    test('test-tier sync boolean functions, required bool params, and optional bool parameter overloads drop Helpers.isTrue', () => {
        expect(sharedOut).toContain('public boolean isTemporaryFailure(Object e)');
        expect(sharedOut).toContain('public boolean tickerExceptionNeedsOhlcv(Object ex, Object exchange, Object ticker)');
        expect(sharedOut).toContain('public Object assertStrict(Object exchange, boolean strictCheck)');
        expect(sharedOut).toContain('return ((strictCheck)) ? 1 : 2;');
        expect(sharedOut).toContain('public void assertBox(Object exchange, Object entry)');
        expect(sharedOut).toContain('assertBox(exchange, entry, "timestamp", true);');
        expect(sharedOut).toContain('public void assertBox(Object exchange, Object entry, Object key)');
        expect(sharedOut).toContain('assertBox(exchange, entry, key, true);');
        expect(sharedOut).toContain('public void assertBox(Object exchange, Object entry, Object key, boolean allowNull)');
        expect(sharedOut).toContain('if (key == null) { key = "timestamp"; }');
        expect(sharedOut).toContain('if (((key instanceof Integer) || (key instanceof Long)))');
        expect(sharedOut).toContain('if (!java.util.Objects.equals(entry, null) || allowNull)');
        expect(sharedOut).not.toContain('Helpers.isTrue(');
    });

    test('negative: untyped fields, non-literal safeBool defaults, and untyped Object operands keep Helpers.isTrue', () => {
        expect(testOut).toContain('if (Helpers.isTrue(this.rawFlag))');
        expect(testOut).toContain('if (Helpers.isTrue(exchange.safeBool(entry, "x", fallback)))');
        expect(testOut).toContain('if (Helpers.isTrue(entry))');
        expect(venueOut).toContain('if (((entry instanceof Integer) || (entry instanceof Long)))');
        expect(venueOut).toContain('if (Helpers.isTrue(entry))');
    });
});
