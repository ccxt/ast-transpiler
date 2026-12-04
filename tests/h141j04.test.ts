import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import path from 'path';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

describe('java test-tier concrete equality typing without Helpers.isEqual', () => {
    const TMP = path.join(__dirname, 'files', 'tmp-h141j04');
    const HELPERS_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'tests.helpers.ts');
    const TEST_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'Exchange', 'test.equality.ts');
    const BASE_FIXTURE = path.join(TMP, 'ts', 'src', 'base', 'Exchange.ts');
    const VENUE_FIXTURE = path.join(TMP, 'ts', 'src', 'bitfake.ts');
    const helpersSource =
        'export function crc32 (s: any, signed: boolean): any { return 0; }\n' +
        'export function convertAscii (s: any): any { return s; }\n' +
        'export function isNullValue (v: any) { return v === null; }\n';
    const testSource =
        'import { crc32, convertAscii, isNullValue } from "../tests.helpers.js";\n' +
        'class EqualityTest {\n' +
        '    countSignificantKeys (exchange: any, target: any) {\n' +
        '        const keys = Object.keys (target);\n' +
        '        let count = 0;\n' +
        '        for (let i = 0; i < keys.length; i++) {\n' +
        '            count = count + 1;\n' +
        '        }\n' +
        '        return count;\n' +
        '    }\n' +
        '    checkAll (exchange: any, d: any, list: any[], a: any, b: any) {\n' +
        '        const c1 = crc32 ("hello", true) === 907060870;\n' +
        '        const c2 = crc32 ("neg", true) === -51055998;\n' +
        '        const i1 = exchange.safeInteger (d, "i") === 1;\n' +
        '        const i2 = exchange.safeTimestamp (d, "t") === 1000;\n' +
        '        const i3 = exchange.safeIntegerOmitZero (d, "i") === 3;\n' +
        '        const f1 = exchange.safeFloat (d, "i") === parseFloat (1 as any);\n' +
        '        const f2 = exchange.safeFloat (d, "f") === 0.123;\n' +
        '        const f3 = exchange.safeFloat (d, "x", 5) === 5;\n' +
        '        const n1 = exchange.safeNumber (d, "i") === exchange.parseNumber (1);\n' +
        '        const v1 = exchange.safeValue (d, "i") === 1;\n' +
        '        const v2 = exchange.safeValue (d, "f") === 0.123;\n' +
        '        const p1 = exchange.parseToNumeric (a) === exchange.parseToNumeric (b);\n' +
        '        const numA = exchange.parseToNumeric (a);\n' +
        '        const numB = exchange.parseToNumeric (b);\n' +
        '        const p2 = numA === numB;\n' +
        '        const s1 = convertAscii (a) === convertAscii (b);\n' +
        '        const keysA = Object.keys (d);\n' +
        '        const keysB = Object.keys (d);\n' +
        '        let lenA = keysA.length;\n' +
        '        let lenB = keysB.length;\n' +
        '        lenA = this.countSignificantKeys (exchange, d);\n' +
        '        lenB = this.countSignificantKeys (exchange, d);\n' +
        '        const sameLen = lenA === lenB;\n' +
        '        const ids: Record<string, any> = {};\n' +
        '        const m = exchange.safeDict (d, "m", {});\n' +
        '        const sym = m["symbol"];\n' +
        '        ids[sym] = m["id"];\n' +
        '        const diffId = ids[sym] !== m["id"];\n' +
        '        let lastTs = undefined;\n' +
        '        const ts = m["timestamp"];\n' +
        '        const sameTs = ts === lastTs;\n' +
        '        lastTs = ts;\n' +
        '        const sanA = (isNullValue (a)) ? undefined : a;\n' +
        '        const sanB = (isNullValue (b)) ? undefined : b;\n' +
        '        const sameSan = sanA === sanB;\n' +
        '        let compNum = sanA;\n' +
        '        let storNum = sanB;\n' +
        '        compNum = exchange.parseToNumeric (sanA);\n' +
        '        storNum = exchange.parseToNumeric (sanB);\n' +
        '        const sameComp = compNum === storNum;\n' +
        '        const cfg = exchange.safeDict (d, "cfg", {});\n' +
        '        const val = cfg["k"];\n' +
        '        const isEmpty = (val === undefined) || (val === "") || (val === false) || (val === 0);\n' +
        '        const neg1 = a === b;\n' +
        '        const neg2 = a === 5;\n' +
        '        return [ c1, c2, i1, i2, i3, f1, f2, f3, n1, v1, v2, p1, p2, s1, sameLen, diffId, sameTs, sameSan, sameComp, isEmpty, neg1, neg2 ];\n' +
        '    }\n' +
        '}\n';
    const venueSource =
        'class bitfake {\n' +
        '    check (a: any, b: any) {\n' +
        '        const r1 = a === b;\n' +
        '        const r2 = a === 5;\n' +
        '        return [ r1, r2 ];\n' +
        '    }\n' +
        '}\n';

    const baseSource =
        'export class Exchange {\n' +
        '    // METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT\n' +
        '    noop () {}\n' +
        '    parseToNumeric (number: any): number {\n' +
        '        const s = String (number);\n' +
        '        if (s.indexOf (".") >= 0) {\n' +
        '            return parseFloat (s);\n' +
        '        }\n' +
        '        return parseInt (s);\n' +
        '    }\n' +
        '}\n';

    let testOut: string;
    let baseOut: string;
    let venueOut: string;

    beforeAll(() => {
        fs.mkdirSync(path.dirname(TEST_FIXTURE), { recursive: true });
        fs.mkdirSync(path.dirname(BASE_FIXTURE), { recursive: true });
        fs.mkdirSync(path.dirname(VENUE_FIXTURE), { recursive: true });
        fs.writeFileSync(HELPERS_FIXTURE, helpersSource);
        fs.writeFileSync(TEST_FIXTURE, testSource);
        fs.writeFileSync(BASE_FIXTURE, baseSource);
        fs.writeFileSync(VENUE_FIXTURE, venueSource);
        const t = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });
        testOut = t.transpileJavaByPath(TEST_FIXTURE).content;
        baseOut = t.transpileJavaByPath(BASE_FIXTURE).content;
        venueOut = t.transpileJavaByPath(VENUE_FIXTURE).content;
    });

    afterAll(() => {
        fs.rmSync(TMP, { recursive: true, force: true });
    });

    test('test-tier concrete Long/Double/String/canonical/same-source equalities drop Helpers.isEqual', () => {
        expect(testOut).toContain('public long countSignificantKeys(');
        expect(testOut).toContain('long count = 0;');
        expect(testOut).toContain('for (var i = 0;');
        expect(testOut).not.toContain('for (long i = 0;');
        expect(testOut).toContain('long lenA = ');
        expect(testOut).toContain('long lenB = ');
        expect(testOut).toContain('(lenA == lenB)');
        // H142-J05 emits direct io.github.ccxt.base.Crypto.Crc32 instead of deleted BaseTest.crc32
        expect(testOut).toContain('java.util.Objects.equals(io.github.ccxt.base.Crypto.Crc32("hello", true), 907060870L)');
        expect(testOut).toContain('java.util.Objects.equals(io.github.ccxt.base.Crypto.Crc32("neg", true), -51055998L)');
        expect(testOut).toContain('java.util.Objects.equals(exchange.safeInteger(d, "i"), 1L)');
        expect(testOut).toContain('java.util.Objects.equals(exchange.safeTimestamp(d, "t"), 1000L)');
        expect(testOut).toContain('java.util.Objects.equals(exchange.safeIntegerOmitZero(d, "i"), 3L)');
        expect(testOut).toContain('java.util.Objects.equals(exchange.safeFloat(d, "i"), Helpers.parseFloat(((Object)1)))');
        expect(testOut).toContain('java.util.Objects.equals(exchange.safeFloat(d, "f"), 0.123)');
        expect(testOut).toContain('java.util.Objects.equals(exchange.safeFloat(d, "x", 5), 5.0)');
        expect(testOut).toContain('java.util.Objects.equals(exchange.safeNumber(d, "i"), exchange.parseNumber(1))');
        expect(testOut).toContain('java.util.Objects.equals(exchange.safeValue(d, "i"), 1)');
        expect(testOut).toContain('java.util.Objects.equals(exchange.safeValue(d, "f"), 0.123)');
        expect(baseOut).toContain('public Number parseToNumeric(Object number)');
        expect(testOut).toContain('Number numA = exchange.parseToNumeric(a);');
        expect(testOut).toContain('Number numB = exchange.parseToNumeric(b);');
        expect(testOut).toContain('(exchange.parseToNumeric(a).doubleValue() == exchange.parseToNumeric(b).doubleValue())');
        expect(testOut).toContain('(numA.doubleValue() == numB.doubleValue())');
        // H142-J05 lowers convertAscii to java.util.Objects.toString
        expect(testOut).toContain('java.util.Objects.equals(java.util.Objects.toString(a, null), java.util.Objects.toString(b, null))');
        expect(testOut).toContain('!java.util.Objects.equals(');
        expect(testOut).toContain('java.util.Objects.equals(ts, lastTs)');
        expect(testOut).toContain('java.util.Objects.equals(sanA, sanB)');
        expect(testOut).toContain('java.util.Objects.equals(compNum, storNum)');
        expect(testOut).toContain('(java.util.Objects.equals(val, 0))');
    });

    test('negative: unproven Object equalities in test tier and venue tier keep Helpers.isEqual', () => {
        expect(testOut).toContain('Helpers.isEqual(a, b)');
        expect(testOut).toContain('Helpers.isEqual(a, 5)');
        expect(venueOut).toContain('Helpers.isEqual(a, b)');
        expect(venueOut).toContain('Helpers.isEqual(a, 5)');
    });
});
