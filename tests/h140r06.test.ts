import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

describe('H140-R06: native Rust test-tier lowering for tiny test helpers', () => {
    const runTestFile = (code: string, relFile = 'ts/src/test/sample.ts', extraFiles: Record<string, string> = {}) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h140-r06-'));
        for (const [ rel, text ] of Object.entries(extraFiles)) {
            const p = path.join(root, rel);
            fs.mkdirSync(path.dirname(p), { recursive: true });
            fs.writeFileSync(p, text);
        }
        const fullPath = path.join(root, relFile);
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        fs.writeFileSync(fullPath, code);
        const t = new Transpiler({
            'verbose': false,
            'rust': {
                'parser': { 'NUM_LINES_END_FILE': 0 },
                'errorClassesWithSubclasses': [
                    'BaseError', 'ExchangeError', 'AuthenticationError', 'OperationFailed',
                    'NetworkError', 'ExchangeNotAvailable', 'InvalidNonce',
                ],
            },
        });
        try {
            return t.transpileRustByPath(fullPath).content;
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };

    test('Date.now() emits native SystemTime epoch millis and types now/ends as i64', () => {
        const out = runTestFile(
            'async function testWatch () {\n' +
            '    let response: any = undefined;\n' +
            '    let now = Date.now ();\n' +
            '    const ends = now + 10000;\n' +
            '    while (now < ends) {\n' +
            '        now = Date.now ();\n' +
            '    }\n' +
            '    return response;\n' +
            '}\n',
            'ts/src/pro/test/Exchange/test.watchLiquidationsForSymbols.ts',
        );
        expect(out).toContain('let mut now: i64 = std::time::SystemTime::now()');
        expect(out).toContain('let mut ends: i64 = (now + 10000);');
        expect(out).toContain('while now < ends {');
        expect(out).not.toContain('date_now(');
    });

    test('parseFloat of numeric literal folds to Value::Float while variable number keeps helper', () => {
        const out = runTestFile(
            'function testSafe (x: number) {\n' +
            '    const a = parseFloat (1 as any);\n' +
            '    const b = parseFloat (2 as any);\n' +
            '    const c = parseFloat (3 as any);\n' +
            '    const d = parseFloat (x as any);\n' +
            '    return [ a, b, c, d ];\n' +
            '}\n',
        );
        expect(out).toContain('let mut a: Value = Value::Float(1.0);');
        expect(out).toContain('let mut b: Value = Value::Float(2.0);');
        expect(out).toContain('let mut c: Value = Value::Float(3.0);');
        expect(out).toContain('parseFloat(x)');
    });

    test('method.toString().includes(lit) emits native format!().contains() without contains helper', () => {
        const out = runTestFile(
            'function testTicker (method: any) {\n' +
            "    if (!(method.toString ().includes ('BidsAsks'))) {\n" +
            '        return true;\n' +
            '    }\n' +
            '    return false;\n' +
            '}\n',
            'ts/src/test/Exchange/base/test.ticker.ts',
        );
        expect(out).toContain('format!("{}", method).contains("BidsAsks")');
        expect(out).not.toContain('contains(&');
    });

    test('untyped array includes keeps contains helper (negative)', () => {
        const t = new Transpiler({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        const out = t.transpileRust('const r = arr.includes(x);').content;
        expect(out).toContain('contains(&arr, &x)');
    });

    test('test-tier split / replace / replaceAll with literal args emit native str methods', () => {
        const out = runTestFile(
            'function run (methodArgv: any, primarySymbol: any, lowerPart: any) {\n' +
            "    const parts = methodArgv.split (',');\n" +
            "    let name = parts[0];\n" +
            "    name = name.replace ('()', '');\n" +
            "    const sec1 = primarySymbol.replace ('BTC', 'ETH');\n" +
            "    const sec2 = primarySymbol.replaceAll ('BTC', 'ETH');\n" +
            "    const dedashed = lowerPart.replaceAll ('-', ' ');\n" +
            '    return [ parts, name, sec1, sec2, dedashed ];\n' +
            '}\n',
        );
        expect(out).toContain('__s.split(",").map(Value::from).collect()');
        expect(out).toContain('__s.replace("()", "")');
        expect(out).toContain('__s.replace("BTC", "ETH")');
        expect(out).toContain('__s.replace("-", " ")');
        expect(out).not.toContain('split(&');
        expect(out).not.toContain('replace_str(');
        expect(out).not.toContain('replace_all_str(');
    });

    test('non-test untyped split / replace / replaceAll keep helpers (negative)', () => {
        const t = new Transpiler({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        const out = t.transpileRust(
            'const a = s.split(",");\n' +
            'const b = s.replace("a", "b");\n' +
            'const c = s.replaceAll("a", "b");',
        ).content;
        expect(out).toContain('split(&s,');
        expect(out).toContain('replace_str(&s,');
        expect(out).toContain('replace_all_str(&s,');
    });

    test('test-tier Object.values emits native as_map().values() without object_values helper', () => {
        const out = runTestFile(
            'function testFetch (markets: any, exchange: any) {\n' +
            '    const marketValues = Object.values (markets);\n' +
            '    const allMarkets = Object.values (exchange.markets);\n' +
            '    const fetched: any[] = exchange.fetchMarkets ();\n' +
            '    const fetchedValues = Object.values (fetched);\n' +
            '    return [ marketValues, allMarkets, fetchedValues ];\n' +
            '}\n',
            'ts/src/test/Exchange/test.loadMarkets.ts',
        );
        expect(out).toContain('markets.as_map()');
        expect(out).toContain('fetched.as_map()');
        expect(out).toContain('__m.values().cloned().collect()');
        expect(out).not.toContain('object_values(');
    });

    test('non-test untyped Object.values keeps object_values helper (negative)', () => {
        const t = new Transpiler({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        const out = t.transpileRust('const v = Object.values(d);').content;
        expect(out).toContain('object_values(&d)');
    });

    const errorStubs = {
        'ts/src/test/stubs.ts':
            'export class AuthenticationError extends Error {}\n' +
            'export class OperationFailed extends Error {}\n' +
            'export class ExchangeNotAvailable extends Error {}\n' +
            'export class NotSupported extends Error {}\n' +
            'export class NetworkError extends Error {}\n' +
            'export class InvalidNonce extends Error {}\n' +
            'export function getRootException (e: any): any { return e; }\n' +
            'export function exceptionMessage (e: any): any { return e; }\n' +
            'export function customSink (e: any): void {}\n' +
            'export const testSharedMethods: any = {};\n',
    };

    test('test-tier catch bindings type as CaughtError and emit native is_instance_of / names', () => {
        const out = runTestFile(
            "import { AuthenticationError, OperationFailed, ExchangeNotAvailable, NotSupported, NetworkError, InvalidNonce, getRootException, exceptionMessage, testSharedMethods } from './stubs';\n" +
            'function testCatch (f: any) {\n' +
            '    let notSupported = false;\n' +
            '    try { f (); } catch (ex) {\n' +
            '        const e = getRootException (ex);\n' +
            '        const isAuth = (e instanceof AuthenticationError);\n' +
            '        const isOp = (e instanceof OperationFailed);\n' +
            '        const isUnavail = (e instanceof ExchangeNotAvailable);\n' +
            '        const isNotSup = (e instanceof NotSupported);\n' +
            '        if (isAuth || isOp || isUnavail || isNotSup) { return exceptionMessage (e); }\n' +
            '    }\n' +
            '    try { f (); } catch (e) {\n' +
            '        if (!testSharedMethods.isTemporaryFailure (e) && !(e instanceof InvalidNonce)) {\n' +
            '            throw e;\n' +
            '        }\n' +
            '    }\n' +
            '    try { f (); } catch (e) {\n' +
            '        if (!(e instanceof NetworkError)) { throw e; }\n' +
            '    }\n' +
            '    try { f (); } catch (e) {\n' +
            '        notSupported = (e instanceof NotSupported);\n' +
            '    }\n' +
            '    return notSupported;\n' +
            '}\n',
            'ts/src/test/tests.ts',
            errorStubs,
        );
        expect(out).toContain('ccxt::error::CaughtError');
        expect(out).toContain('let e: ccxt::error::CaughtError = getRootException(ex);');
        expect(out).toContain('e.is_instance_of("AuthenticationError")');
        expect(out).toContain('e.is_instance_of("OperationFailed")');
        expect(out).toContain('e.is_instance_of("ExchangeNotAvailable")');
        expect(out).toContain('e.names("NotSupported")');
        expect(out).toContain('testSharedMethods.isTemporaryFailure(e)');
        expect(out).toContain('e.is_instance_of("InvalidNonce")');
        expect(out).toContain('e.is_instance_of("NetworkError")');
        expect(out).toContain('notSupported = Value::Bool(e.names("NotSupported"));');
        expect(out).not.toContain('is_instance(');
    });

    test('test-tier catch binding passed to unknown sink stays Value (negative)', () => {
        const out = runTestFile(
            "import { customSink } from './stubs';\n" +
            'function testUnknown (f: any) {\n' +
            '    try { f (); } catch (e) { customSink (e); }\n' +
            '}\n',
            'ts/src/test/tests.ts',
            errorStubs,
        );
        expect(out).not.toContain('CaughtError');
    });
});
