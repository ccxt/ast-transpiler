import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import path from 'path';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

describe('java test-tier native BaseTest wrapper elimination (H142-J05)', () => {
    const TMP = path.join(__dirname, 'files', 'tmp-h142j05');
    const HELPERS_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'tests.helpers.ts');
    const MAIN_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'tests.ts');
    const CRYPTO_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'base', 'test.crypto_sample.ts');
    const VENUE_FIXTURE = path.join(TMP, 'ts', 'src', 'bitfake.ts');

    const helpersSource =
        'export function isLinux (extra?: any) { return false; }\n' +
        'export function getEnvVars (extra?: any): Record<string, string> { return {}; }\n' +
        'export function getRootException (exc: any, extra?: any) { return exc; }\n' +
        'export function convertAscii (data: any, extra?: any) { return data; }\n' +
        'export function hash (req: any, alg?: any, dig?: any) { return req; }\n' +
        'export function hmac (req: any, sec: any, alg?: any, dig?: any) { return req; }\n' +
        'export function rsa (req: any, sec: any, alg?: any) { return req; }\n' +
        'export function ecdsa (req: any, sec: any, curve?: any, alg?: any) { return {}; }\n' +
        'export function crc32 (s: any, signed?: any) { return 0; }\n' +
        'export function encode (s: any) { return s; }\n' +
        'export function jwt (data: any, sec: any, alg: any, isRsa: boolean) { return ""; }\n' +
        'export function sha1 () { return "sha1"; }\n' +
        'export function sha256 () { return "sha256"; }\n' +
        'export function md5 () { return "md5"; }\n' +
        'export function secp256k1 () { return "secp256k1"; }\n';
    const mainSource =
        'import { isLinux, getEnvVars, getRootException, convertAscii } from "./tests.helpers.js";\n' +
        'class MainSample {\n' +
        '    check (ex: any, raw: any) {\n' +
        '        const linux = isLinux ();\n' +
        '        const envVars = getEnvVars ();\n' +
        '        const e = getRootException (ex);\n' +
        '        const label = "abc";\n' +
        '        const sameStr = convertAscii (label) === convertAscii ("abc");\n' +
        '        const convertedObj = convertAscii (raw);\n' +
        '        if (isLinux ()) { return [ linux, envVars, e, sameStr, convertedObj ]; }\n' +
        '        return undefined;\n' +
        '    }\n' +
        '    shadowed (isLinux: any, getEnvVars: any, getRootException: any, convertAscii: any, x: any) {\n' +
        '        const a = isLinux ();\n' +
        '        const b = getEnvVars ();\n' +
        '        const c = getRootException (x);\n' +
        '        const d = convertAscii (x);\n' +
        '        return [ a, b, c, d ];\n' +
        '    }\n' +
        '    wrongArity (x: any, y: any) {\n' +
        '        return [ isLinux (x), getEnvVars (x), getRootException (x, y), convertAscii (x, y) ];\n' +
        '    }\n' +
        '}\n';
    const cryptoSource =
        'import { hash, hmac, rsa, ecdsa, crc32, encode, jwt, sha1, sha256, md5, secp256k1 } from "../tests.helpers.js";\n' +
        'function testCryptoSample (raw: any) {\n' +
        '    const key = "pem";\n' +
        '    const h1 = hash (encode ("cheese"), sha256, "hex");\n' +
        '    const h2 = hash (encode (""), md5, "hex");\n' +
        '    const h3 = hash (encode ("nutella"), sha1, "hex");\n' +
        '    const m1 = hmac (encode ("hello"), encode ("there"), sha256, "hex");\n' +
        '    const m2 = hmac (encode ("a"), encode ("b"), md5);\n' +
        '    const sig1 = ecdsa ("1a", key, secp256k1, sha256);\n' +
        '    const sig2 = ecdsa (key, key, secp256k1, undefined);\n' +
        '    const r1 = rsa ("hello", key, sha256);\n' +
        '    const j1 = jwt ({ "a": "b" }, encode (key), sha256, true);\n' +
        '    const c1 = crc32 ("hello", true) === 907060870;\n' +
        '    const encRaw = encode (raw);\n' +
        '    return [ h1, h2, h3, m1, m2, sig1, sig2, r1, j1, c1, encRaw ];\n' +
        '}\n' +
        'function testCryptoShadowed (hash: any, hmac: any, rsa: any, ecdsa: any, crc32: any, encode: any, sha256: any, x: any) {\n' +
        '    return [ hash (encode (x), sha256, "hex"), hmac (x, x, sha256, "hex"), rsa (x, x, sha256), ecdsa (x, x, sha256, sha256), crc32 (x, true) ];\n' +
        '}\n';
    const venueSource =
        'import { isLinux, getEnvVars, getRootException, convertAscii, hash, encode, sha256 } from "./test/tests.helpers.js";\n' +
        'class bitfake {\n' +
        '    check (x: any) {\n' +
        '        if (isLinux ()) { return [ getEnvVars (), getRootException (x), convertAscii (x), hash (encode (x), sha256, "hex") ]; }\n' +
        '        return undefined;\n' +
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
        mainOut = t.transpileJavaByPath(MAIN_FIXTURE).content;
        cryptoOut = t.transpileJavaByPath(CRYPTO_FIXTURE).content;
        venueOut = t.transpileJavaByPath(VENUE_FIXTURE).content;
    });

    afterAll(() => {
        fs.rmSync(TMP, { recursive: true, force: true });
    });

    test('test-tier isLinux, getEnvVars, getRootException, and convertAscii emit native Java with typed locals', () => {
        expect(mainOut).toContain('boolean linux = System.getProperty("os.name").toLowerCase().contains("linux");');
        expect(mainOut).toContain('java.util.Map<String, String> envVars = System.getenv();');
        expect(mainOut).toContain('Throwable e = io.github.ccxt.BaseExchange.unwrap(ex);');
        expect(mainOut).toContain('java.util.Objects.equals(label, "abc")');
        expect(mainOut).toContain('String convertedObj = java.util.Objects.toString(raw, null);');
        expect(mainOut).toContain('if (System.getProperty("os.name").toLowerCase().contains("linux"))');
        expect(mainOut).not.toContain('Helpers.isTrue(');
    });

    test('test-tier crypto wrappers emit direct Crypto.* calls, UTF-8 getBytes, and string algorithm names', () => {
        expect(cryptoOut).toContain('io.github.ccxt.base.Crypto.Hash("cheese".getBytes(java.nio.charset.StandardCharsets.UTF_8), "sha256", "hex")');
        expect(cryptoOut).toContain('io.github.ccxt.base.Crypto.Hash("".getBytes(java.nio.charset.StandardCharsets.UTF_8), "md5", "hex")');
        expect(cryptoOut).toContain('io.github.ccxt.base.Crypto.Hash("nutella".getBytes(java.nio.charset.StandardCharsets.UTF_8), "sha1", "hex")');
        expect(cryptoOut).toContain('String m1 = io.github.ccxt.base.Crypto.Hmac("hello".getBytes(java.nio.charset.StandardCharsets.UTF_8), "there".getBytes(java.nio.charset.StandardCharsets.UTF_8), "sha256", "hex");');
        expect(cryptoOut).toContain('String m2 = io.github.ccxt.base.Crypto.Hmac("a".getBytes(java.nio.charset.StandardCharsets.UTF_8), "b".getBytes(java.nio.charset.StandardCharsets.UTF_8), "md5", "hex");');
        expect(cryptoOut).toContain('java.util.Map<String, Object> sig1 = io.github.ccxt.base.Crypto.Ecdsa("1a", key, "secp256k1", "sha256");');
        expect(cryptoOut).toContain('java.util.Map<String, Object> sig2 = io.github.ccxt.base.Crypto.Ecdsa(key, key, "secp256k1", null);');
        expect(cryptoOut).toContain('String r1 = io.github.ccxt.base.Crypto.Rsa("hello", key, "sha256");');
        expect(cryptoOut).toContain('String j1 = io.github.ccxt.base.Crypto.Jwt(new java.util.HashMap<String, Object>() {{');
        expect(cryptoOut).toContain('key.getBytes(java.nio.charset.StandardCharsets.UTF_8), "sha256", true, null);');
        expect(cryptoOut).toContain('java.util.Objects.equals(io.github.ccxt.base.Crypto.Crc32("hello", true), 907060870L)');
        expect(cryptoOut).toContain('byte[] encRaw = String.valueOf(raw).getBytes(java.nio.charset.StandardCharsets.UTF_8);');
    });

    test('negative: shadowed params, wrong arity, and venue files are not rewritten', () => {
        expect(mainOut).toContain('Object a = isLinux();');
        expect(mainOut).toContain('Object b = getEnvVars();');
        expect(mainOut).toContain('Object c = getRootException(x);');
        expect(mainOut).toContain('Object d = convertAscii(x);');
        expect(mainOut).toContain('isLinux(x)');
        expect(mainOut).toContain('getEnvVars(x)');
        expect(mainOut).toContain('getRootException(x, y)');
        expect(mainOut).toContain('convertAscii(x, y)');
        expect(cryptoOut).toMatch(/testCryptoShadowed\([^)]*\)[\s\S]*hash\(encode\(x\), sha256, "hex"\)/);
        expect(cryptoOut).toMatch(/testCryptoShadowed\([^)]*\)[\s\S]*hmac\(x, x, sha256, "hex"\)/);
        expect(cryptoOut).toMatch(/testCryptoShadowed\([^)]*\)[\s\S]*rsa\(x, x, sha256\)/);
        expect(cryptoOut).toMatch(/testCryptoShadowed\([^)]*\)[\s\S]*ecdsa\(x, x, sha256, sha256\)/);
        expect(cryptoOut).toMatch(/testCryptoShadowed\([^)]*\)[\s\S]*crc32\(x, true\)/);
        expect(venueOut).toContain('isLinux()');
        expect(venueOut).toContain('getEnvVars()');
        expect(venueOut).toContain('getRootException(x)');
        expect(venueOut).toContain('convertAscii(x)');
        expect(venueOut).toContain('hash(encode(x), sha256, "hex")');
    });
});
