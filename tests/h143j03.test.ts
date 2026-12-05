import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import path from 'path';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

describe('java test-tier native jwt and jsonParse elimination (H143-J03)', () => {
    const TMP = path.join(__dirname, 'files', 'tmp-h143j03');
    const HELPERS_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'tests.helpers.ts');
    const MAIN_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'tests.ts');
    const CRYPTO_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'base', 'test.crypto_jwt.ts');
    const VENUE_FIXTURE = path.join(TMP, 'ts', 'src', 'bitfake.ts');

    const helpersSource =
        'export function jsonParse (elem: any, extra?: any) { return elem; }\n' +
        'export function jsonStringify (elem: any) { return ""; }\n' +
        'export function jwt (data: any, sec?: any, alg?: any, isRsa?: any, opts?: any, extra?: any) { return ""; }\n' +
        'export function encode (s: any) { return s; }\n' +
        'export function sha256 () { return "sha256"; }\n';
    const cryptoSource =
        'import { jwt, encode, sha256 } from "../tests.helpers.js";\n' +
        'function testJwtSample (rawFlag: any) {\n' +
        '    const key = "pem";\n' +
        '    const j2 = jwt ({ "a": 1 }, encode (key));\n' +
        '    const j3 = jwt ({ "a": 1 }, encode (key), sha256);\n' +
        '    const j4a = jwt ({ "chicken": "salad" }, encode (key), sha256, true);\n' +
        '    const j4b = jwt ({ "lil": "xan" }, encode ("betrayed"), sha256, false);\n' +
        '    const j5 = jwt ({ "a": 1 }, encode (key), sha256, false, { "kid": "1" });\n' +
        '    const badFlag = jwt ({ "a": 1 }, encode (key), sha256, rawFlag);\n' +
        '    const badArity1 = jwt ({ "a": 1 });\n' +
        '    const badArity6 = jwt ({ "a": 1 }, encode (key), sha256, false, undefined, 1);\n' +
        '    return [ j2, j3, j4a, j4b, j5, badFlag, badArity1, badArity6 ];\n' +
        '}\n' +
        'function testJwtShadowed (jwt: any, x: any) {\n' +
        '    return jwt (x, x, sha256, true);\n' +
        '}\n';
    const mainSource =
        'import { jsonParse, jsonStringify } from "./tests.helpers.js";\n' +
        'class MainSample {\n' +
        '    initOfflineExchange (id: string): any { return {}; }\n' +
        '    parseStringCases (exchange: any, newOutput: string, storedOutput: any, res: any) {\n' +
        '        const fromStringify = jsonParse (jsonStringify (res));\n' +
        '        const fromLit = jsonParse ("{\\"a\\":1}");\n' +
        '        const fromStrParam = jsonParse (newOutput);\n' +
        '        const fromExchangeParam = jsonParse (storedOutput);\n' +
        '        return [ fromStringify, fromLit, fromStrParam, fromExchangeParam ];\n' +
        '    }\n' +
        '    parseLocalExchange () {\n' +
        '        const exchange = this.initOfflineExchange ("bit2me");\n' +
        '        let request: any = {};\n' +
        '        request = jsonParse (exchange.last_request_body);\n' +
        '        return request;\n' +
        '    }\n' +
        '    urlencodedSample (url: string) {\n' +
        '        const keyValue = url.split ("=");\n' +
        '        let value: any = keyValue[1];\n' +
        '        if ((value !== undefined) && value.startsWith ("{")) {\n' +
        '            value = jsonParse (value);\n' +
        '        }\n' +
        '        return value;\n' +
        '    }\n' +
        '    splitWithExtraWrite (url: string, fallback: any) {\n' +
        '        const keyValue = url.split ("=");\n' +
        '        let value: any = keyValue[1];\n' +
        '        value = fallback;\n' +
        '        value = jsonParse (value);\n' +
        '        return value;\n' +
        '    }\n' +
        '    splitAcrossLoop (url: string) {\n' +
        '        const keyValue = url.split ("=");\n' +
        '        let value: any = keyValue[1];\n' +
        '        for (let i = 0; i < 2; i++) {\n' +
        '            value = jsonParse (value);\n' +
        '        }\n' +
        '        return value;\n' +
        '    }\n' +
        '    noExchangeObj (raw: any) {\n' +
        '        return jsonParse (raw);\n' +
        '    }\n' +
        '    shadowedParse (jsonParse: any, x: any) {\n' +
        '        return jsonParse (x);\n' +
        '    }\n' +
        '    wrongArityParse (exchange: any, x: any, y: any) {\n' +
        '        return jsonParse (x, y);\n' +
        '    }\n' +
        '}\n';
    const venueSource =
        'import { jwt, jsonParse, jsonStringify, encode, sha256 } from "./test/tests.helpers.js";\n' +
        'class bitfake {\n' +
        '    check (exchange: any, x: any) {\n' +
        '        return [ jwt (x, encode ("k"), sha256, true), jsonParse (jsonStringify (x)), jsonParse (exchange.last_request_body) ];\n' +
        '    }\n' +
        '}\n';

    let mainOut: string;
    let cryptoOut: string;
    let venueOut: string;

    beforeAll(() => {
        fs.mkdirSync(path.dirname(CRYPTO_FIXTURE), { recursive: true });
        fs.writeFileSync(HELPERS_FIXTURE, helpersSource);
        fs.writeFileSync(MAIN_FIXTURE, mainSource);
        fs.writeFileSync(CRYPTO_FIXTURE, cryptoSource);
        fs.writeFileSync(VENUE_FIXTURE, venueSource);
        const t = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });
        const prevResolver = (t.javaTranspiler as any).javaDeclaredLocalTypeResolver;
        (t.javaTranspiler as any).javaDeclaredLocalTypeResolver = (decl: any) => {
            if (decl?.name?.text === 'keyValue') { return 'java.util.List<String>'; }
            return typeof prevResolver === 'function' ? prevResolver(decl) : undefined;
        };
        mainOut = t.transpileJavaByPath(MAIN_FIXTURE).content;
        cryptoOut = t.transpileJavaByPath(CRYPTO_FIXTURE).content;
        venueOut = t.transpileJavaByPath(VENUE_FIXTURE).content;
    });

    afterAll(() => {
        fs.rmSync(TMP, { recursive: true, force: true });
    });

    test('test-tier jwt emits direct Crypto.Jwt with String local type for 2..5 args', () => {
        expect(cryptoOut).toContain('String j2 = io.github.ccxt.base.Crypto.Jwt(');
        expect(cryptoOut).toContain('key.getBytes(java.nio.charset.StandardCharsets.UTF_8), null, false, null);');
        expect(cryptoOut).toContain('String j3 = io.github.ccxt.base.Crypto.Jwt(');
        expect(cryptoOut).toContain('key.getBytes(java.nio.charset.StandardCharsets.UTF_8), "sha256", false, null);');
        expect(cryptoOut).toContain('String j4a = io.github.ccxt.base.Crypto.Jwt(');
        expect(cryptoOut).toContain('key.getBytes(java.nio.charset.StandardCharsets.UTF_8), "sha256", true, null);');
        expect(cryptoOut).toContain('String j4b = io.github.ccxt.base.Crypto.Jwt(');
        expect(cryptoOut).toContain('"betrayed".getBytes(java.nio.charset.StandardCharsets.UTF_8), "sha256", false, null);');
        expect(cryptoOut).toContain('String j5 = io.github.ccxt.base.Crypto.Jwt(');
        expect(cryptoOut).toContain('"sha256", false, new java.util.HashMap<String, Object>()');
    });

    test('test-tier jsonParse emits JsonHelper.deserialize on static String and List<String> split-element, else exchange.parseJson', () => {
        expect(mainOut).toContain('io.github.ccxt.base.JsonHelper.deserialize(io.github.ccxt.base.Functions.json(res))');
        expect(mainOut).toContain('io.github.ccxt.base.JsonHelper.deserialize("{\\"a\\":1}")');
        expect(mainOut).toContain('io.github.ccxt.base.JsonHelper.deserialize(newOutput)');
        expect(mainOut).toContain('exchange.parseJson(storedOutput)');
        expect(mainOut).toContain('request = exchange.parseJson(exchange.last_request_body);');
        expect(mainOut).toContain('value = io.github.ccxt.base.JsonHelper.deserialize((keyValue == null || 1 >= keyValue.size() ? null : keyValue.get(1)));');
    });

    test('negative: shadowed params, non-boolean jwt flag, wrong arity, unsafe split rewrites, missing exchange, and venue files keep original calls', () => {
        expect(cryptoOut).toContain('Object badFlag = jwt(');
        expect(cryptoOut).toContain('Object badArity1 = jwt(');
        expect(cryptoOut).toContain('Object badArity6 = jwt(');
        expect(cryptoOut).toMatch(/testJwtShadowed\([^)]*\)[\s\S]*return jwt\(x, x, "sha256", true\);/);
        expect(mainOut).toMatch(/splitWithExtraWrite\([^)]*\)[\s\S]*value = jsonParse\(value\);/);
        expect(mainOut).toMatch(/splitAcrossLoop\([^)]*\)[\s\S]*value = jsonParse\(value\);/);
        expect(mainOut).toMatch(/noExchangeObj\([^)]*\)[\s\S]*return jsonParse\(raw\);/);
        expect(mainOut).toMatch(/shadowedParse\([^)]*\)[\s\S]*return jsonParse\(x\);/);
        expect(mainOut).toMatch(/wrongArityParse\([^)]*\)[\s\S]*return jsonParse\(x, y\);/);
        expect(venueOut).toContain('jwt(x, encode("k"), sha256, true)');
        expect(venueOut).toContain('jsonParse(jsonStringify(x))');
        expect(venueOut).toContain('jsonParse(exchange.last_request_body)');
    });
});
