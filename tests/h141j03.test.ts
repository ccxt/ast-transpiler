import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import path from 'path';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

describe('java test-tier native isNullValue, jsonStringify, and base-test equals', () => {
    const TMP = path.join(__dirname, 'files', 'tmp-h141j03');
    const HELPERS_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'tests.helpers.ts');
    const MAIN_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'tests.ts');
    const BASE_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'base', 'test.sample.ts');
    const EXCHANGE_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'Exchange', 'test.sample.ts');
    const VENUE_FIXTURE = path.join(TMP, 'ts', 'src', 'bitfake.ts');

    const helpersSource =
        'export function isNullValue (v: any, extra?: any) { return v === null; }\n' +
        'export function jsonStringify (v: any, extra?: any) { return JSON.stringify (v); }\n' +
        'export function jsonParse (v: any) { return JSON.parse (v); }\n';
    const mainSource =
        'import { isNullValue, jsonStringify, jsonParse } from "./tests.helpers.js";\n' +
        'class MainSample {\n' +
        '    check (a: any, b: any) {\n' +
        '        const missing = isNullValue (a);\n' +
        '        const serialized = jsonStringify (a);\n' +
        '        const roundtrip = jsonParse (jsonStringify (b));\n' +
        '        if (isNullValue (a) && !isNullValue (b)) { return serialized; }\n' +
        '        const clean = (isNullValue (a)) ? undefined : a;\n' +
        '        return "out: " + jsonStringify (clean) + roundtrip + missing;\n' +
        '    }\n' +
        '    shadowed (isNullValue: any, jsonStringify: any, x: any) {\n' +
        '        const a = isNullValue (x);\n' +
        '        const b = jsonStringify (x);\n' +
        '        return [ a, b ];\n' +
        '    }\n' +
        '    wrongArity (x: any, y: any) {\n' +
        '        const a = isNullValue (x, y);\n' +
        '        const b = jsonStringify (x, y);\n' +
        '        return [ a, b ];\n' +
        '    }\n' +
        '}\n';
    const baseSource =
        'function equals (a: any, b: any) { return a === b; }\n' +
        'function testSample (a: any, b: any) {\n' +
        '    const same = equals (a, b);\n' +
        '    if (equals (a, { "k": 1 })) { return same; }\n' +
        '    return equals (a, b);\n' +
        '}\n' +
        'function testShadowed (equals: any, a: any, b: any) {\n' +
        '    return equals (a, b);\n' +
        '}\n';
    const exchangeSource =
        'function equals (a: any, b: any) { return a === b; }\n' +
        'function testExchangeSample (a: any, b: any) {\n' +
        '    return equals (a, b);\n' +
        '}\n';
    const venueSource =
        'import { isNullValue, jsonStringify } from "./test/tests.helpers.js";\n' +
        'function equals (a: any, b: any) { return a === b; }\n' +
        'class bitfake {\n' +
        '    check (a: any, b: any) {\n' +
        '        if (isNullValue (a)) { return jsonStringify (b); }\n' +
        '        return equals (a, b);\n' +
        '    }\n' +
        '}\n';

    let mainOut: string;
    let baseOut: string;
    let exchangeOut: string;
    let venueOut: string;

    beforeAll(() => {
        fs.mkdirSync(path.dirname(BASE_FIXTURE), { recursive: true });
        fs.mkdirSync(path.dirname(EXCHANGE_FIXTURE), { recursive: true });
        fs.writeFileSync(HELPERS_FIXTURE, helpersSource);
        fs.writeFileSync(MAIN_FIXTURE, mainSource);
        fs.writeFileSync(BASE_FIXTURE, baseSource);
        fs.writeFileSync(EXCHANGE_FIXTURE, exchangeSource);
        fs.writeFileSync(VENUE_FIXTURE, venueSource);
        const t = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });
        mainOut = t.transpileJavaByPath(MAIN_FIXTURE).content;
        baseOut = t.transpileJavaByPath(BASE_FIXTURE).content;
        exchangeOut = t.transpileJavaByPath(EXCHANGE_FIXTURE).content;
        venueOut = t.transpileJavaByPath(VENUE_FIXTURE).content;
    });

    afterAll(() => {
        fs.rmSync(TMP, { recursive: true, force: true });
    });

    test('test-tier isNullValue and jsonStringify emit Objects.equals(..., null) and Functions.json(...) with typed locals', () => {
        expect(mainOut).toContain('boolean missing = java.util.Objects.equals(a, null);');
        expect(mainOut).toContain('String serialized = io.github.ccxt.base.Functions.json(a);');
        expect(mainOut).toContain('Object roundtrip = io.github.ccxt.base.JsonHelper.deserialize(io.github.ccxt.base.Functions.json(b));');
        expect(mainOut).toContain('if (java.util.Objects.equals(a, null) && !java.util.Objects.equals(b, null))');
        expect(mainOut).toContain('Object clean = ((java.util.Objects.equals(a, null))) ? null : a;');
        expect(mainOut).toContain('io.github.ccxt.base.Functions.json(clean)');
        expect(mainOut).not.toContain('Helpers.isTrue(');
    });

    test('base-test equals emits java.util.Objects.equals with primitive boolean typing', () => {
        expect(baseOut).toContain('boolean same = java.util.Objects.equals(a, b);');
        expect(baseOut).toContain('if (java.util.Objects.equals(a, new java.util.HashMap<String, Object>() {{');
        expect(baseOut).toContain('return java.util.Objects.equals(a, b);');
        expect(baseOut).not.toContain('Helpers.isTrue(');
    });

    test('negative: shadowed params, wrong arity, non-base test equals, and venue files are not rewritten', () => {
        expect(mainOut).toContain('Object a = isNullValue(x);');
        expect(mainOut).toContain('Object b = jsonStringify(x);');
        expect(mainOut).toContain('isNullValue(x, y)');
        expect(mainOut).toContain('jsonStringify(x, y)');
        expect(baseOut).toMatch(/testShadowed\([^)]*\)[\s\S]*return equals\(a, b\);/);
        expect(exchangeOut).toContain('return equals(a, b);');
        expect(venueOut).toContain('isNullValue(a)');
        expect(venueOut).toContain('jsonStringify(b)');
        expect(venueOut).toContain('equals(a, b)');
    });
});
