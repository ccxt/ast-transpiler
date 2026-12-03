import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

describe('H142-R05: test-tier native getRootException, convertAscii, exceptionMessage, jsonStringify, jsonParse', () => {
    const run = (files: { [rel: string]: string }, target: string, enableFlag = true) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astfx-h142r05-'));
        try {
            for (const [ rel, body ] of Object.entries(files)) {
                const full = path.join(root, rel);
                fs.mkdirSync(path.dirname(full), { recursive: true });
                fs.writeFileSync(full, body);
            }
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
            if (enableFlag) {
                (t.rustTranspiler as any).rustTestNativeHelpers = true;
            }
            return t.transpileRustByPath(path.join(root, target)).content;
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };

    const helpersStub = 'export class AuthenticationError extends Error {}\n'
        + 'export class NotSupported extends Error {}\n'
        + 'export function getRootException (e: any): any { return e; }\n'
        + 'export function convertAscii (s: any): any { return s; }\n'
        + 'export function exceptionMessage (e: any): any { return ""; }\n'
        + 'export function jsonStringify (v: any): any { return ""; }\n'
        + 'export function jsonParse (s: any): any { return s; }\n';

    test('getRootException and exceptionMessage lower to concrete CaughtError bindings and .message()', () => {
        const testFile = "import { AuthenticationError, NotSupported, getRootException, exceptionMessage } from './tests.helpers.js';\n"
            + 'function checkCatch (f: any) {\n'
            + '    let errMsg: any = undefined;\n'
            + '    try { f (); } catch (ex) {\n'
            + '        const e = getRootException (ex);\n'
            + '        const isAuth = (e instanceof AuthenticationError);\n'
            + '        const isNotSup = (e instanceof NotSupported);\n'
            + '        if (isAuth || isNotSup) { errMsg = exceptionMessage (e); }\n'
            + '    }\n'
            + '    try { f (); } catch (e) {\n'
            + '        errMsg = exceptionMessage (e);\n'
            + '    }\n'
            + '    return errMsg;\n'
            + '}\n';
        const files = {
            'ts/src/test/tests.helpers.ts': helpersStub,
            'ts/src/test/tests.ts': testFile,
            'ts/src/demo.ts': testFile.replace('./tests.helpers.js', './test/tests.helpers.js'),
        };
        const on = run(files, 'ts/src/test/tests.ts', true);
        const off = run(files, 'ts/src/test/tests.ts', false);
        const lib = run(files, 'ts/src/demo.ts', true);
        expect(on).toContain('let e: ccxt::error::CaughtError = ex;');
        expect(on).toContain('errMsg = Value::from(e.message());');
        expect(on).toContain('e.is_instance_of("AuthenticationError")');
        expect(on).toContain('e.names("NotSupported")');
        expect(on).not.toContain('getRootException(');
        expect(on).not.toContain('exceptionMessage(');
        expect(off).toContain('let e: ccxt::error::CaughtError = getRootException(ex);');
        expect(off).toContain('exceptionMessage(e)');
        expect(lib).toContain('getRootException(');
        expect(lib).toContain('exceptionMessage(');
    });

    test('convertAscii, jsonStringify, jsonParse, and jsonParse(jsonStringify(x)) emit native Rust and serde_json', () => {
        const testFile = "import { convertAscii, jsonStringify, jsonParse } from './tests.helpers.js';\n"
            + 'function checkHelpers (exchange: any, a: any, b: any, obj: any) {\n'
            + '    const same = (convertAscii (a) === convertAscii (b));\n'
            + '    const serialized = jsonStringify (obj);\n'
            + '    const parsed = jsonParse (a);\n'
            + '    const body = jsonParse (exchange.last_request_body);\n'
            + '    const roundtrip = jsonParse (jsonStringify (obj));\n'
            + '    return [ same, serialized, parsed, body, roundtrip ];\n'
            + '}\n';
        const files = {
            'ts/src/test/tests.helpers.ts': helpersStub,
            'ts/src/test/tests.ts': testFile,
            'ts/src/demo.ts': testFile.replace('./tests.helpers.js', './test/tests.helpers.js'),
        };
        const on = run(files, 'ts/src/test/tests.ts', true);
        const off = run(files, 'ts/src/test/tests.ts', false);
        const lib = run(files, 'ts/src/demo.ts', true);
        expect(on).toContain('Value::Bool(a == b)');
        expect(on).toContain('Value::Str(serde_json::to_string(&serde_json::Value::from(&obj)).unwrap_or_default().into())');
        expect(on).toContain('a.as_str().and_then(|__s| serde_json::from_str::<serde_json::Value>(__s).ok()).map(Value::from).unwrap_or(Value::Null)');
        expect(on).toContain('exchange.last_request_body.as_str().and_then(|__s| serde_json::from_str::<serde_json::Value>(__s).ok()).map(Value::from).unwrap_or(Value::Null)');
        expect(on).toContain('Value::from(serde_json::Value::from(&obj))');
        expect(on).not.toContain('convertAscii(');
        expect(on).not.toContain('jsonStringify(');
        expect(on).not.toContain('jsonParse(');
        expect(off).toContain('convertAscii(a.clone())');
        expect(off).toContain('jsonStringify(obj.clone())');
        expect(off).toContain('jsonParse(a)');
        expect(lib).toContain('convertAscii(');
        expect(lib).toContain('jsonStringify(');
        expect(lib).toContain('jsonParse(');
    });

    test('jsonParse and jsonStringify on concrete string literal and Vec local emit direct serde_json', () => {
        const testFile = "import { jsonStringify, jsonParse } from './tests.helpers.js';\n"
            + 'function checkTyped () {\n'
            + '    const arr: string[] = [];\n'
            + "    arr.push ('x');\n"
            + '    const s = jsonStringify (arr);\n'
            + '    const p = jsonParse ("{}");\n'
            + '    return [ s, p ];\n'
            + '}\n';
        const files = {
            'ts/src/test/tests.helpers.ts': helpersStub,
            'ts/src/test/tests.ts': testFile,
        };
        const on = run(files, 'ts/src/test/tests.ts', true);
        expect(on).toContain('serde_json::to_string(&serde_json::Value::Array(arr.iter().map(serde_json::Value::from).collect()))');
        expect(on).toContain('serde_json::from_str::<serde_json::Value>("{}").map(Value::from).unwrap_or(Value::Null)');
        expect(on).not.toContain('jsonStringify(');
        expect(on).not.toContain('jsonParse(');
    });

    test('negative: shadowed helpers and non-CaughtError exceptionMessage are not lowered', () => {
        const testFile = "import { getRootException, convertAscii, exceptionMessage, jsonStringify, jsonParse } from './tests.helpers.js';\n"
            + 'function checkNegative (v: any, jsonParse: any, jsonStringify: any, convertAscii: any, getRootException: any) {\n'
            + '    const a = jsonParse (v);\n'
            + '    const b = jsonStringify (v);\n'
            + '    const c = convertAscii (v);\n'
            + '    const d = getRootException (v);\n'
            + '    const e = exceptionMessage (v);\n'
            + '    return [ a, b, c, d, e ];\n'
            + '}\n';
        const files = {
            'ts/src/test/tests.helpers.ts': helpersStub,
            'ts/src/test/tests.ts': testFile,
        };
        const on = run(files, 'ts/src/test/tests.ts', true);
        expect(on).toContain('jsonParse(v.clone())');
        expect(on).toContain('jsonStringify(v.clone())');
        expect(on).toContain('convertAscii(v.clone())');
        expect(on).toContain('getRootException(v)');
        expect(on).toContain('exceptionMessage(v)');
    });
});
