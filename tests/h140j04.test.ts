import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import path from 'path';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

describe('java test-tier typed Map/List element reads', () => {
    const TMP = path.join(__dirname, 'files', 'tmp-h140j04');
    const TEST_FIXTURE = path.join(TMP, 'ts', 'src', 'test', 'Exchange', 'test.sample.ts');
    const VENUE_FIXTURE = path.join(TMP, 'ts', 'src', 'bitfake.ts');
    const testSource =
        'class SampleTest {\n' +
        '    skippedMethods: any = {};\n' +
        '    readFields (exchange: any, methodName: string, dynKey: any) {\n' +
        '        const a = exchange.has["fetchTicker"];\n' +
        '        const b = exchange.has[methodName];\n' +
        '        const c = exchange.has[dynKey];\n' +
        '        const d = this.skippedMethods[methodName];\n' +
        '        const keys = Object.keys (exchange.markets);\n' +
        '        for (let i = 0; i < keys.length; i++) {\n' +
        '            const m = exchange.markets[keys[i]];\n' +
        '            if (m !== undefined) { return m; }\n' +
        '        }\n' +
        '        return [ a, b, c, d ];\n' +
        '    }\n' +
        '}\n' +
        'class BadFieldTest {\n' +
        '    skippedMethods: any = undefined;\n' +
        '    readBad (methodName: string) {\n' +
        '        return this.skippedMethods[methodName];\n' +
        '    }\n' +
        '}\n' +
        'function readLists (exchange: any, rawList: any, envMap: any, idxObj: any, marketMap: any, rawKey: any) {\n' +
        '    const names = [ "alpha", "beta" ];\n' +
        '    const last = rawList[rawList.length - 1];\n' +
        '    const casted = (rawList as any[])[0];\n' +
        '    const envVal = envMap["HOME"];\n' +
        '    const mktVal = (marketMap as Record<string, any>)[rawKey];\n' +
        '    const exId = exchange["id"];\n' +
        '    for (let i = 0; i < names.length; i++) {\n' +
        '        const item = names[i];\n' +
        '        const prev = i > 0 ? rawList[i - 1] : undefined;\n' +
        '        const nextI = i + 1;\n' +
        '        const next = rawList[nextI];\n' +
        '        if (item === prev && next === casted && last === envVal && mktVal === exId) { return rawList[idxObj]; }\n' +
        '    }\n' +
        '    return exchange.unknownField["x"];\n' +
        '}\n';
    const venueSource =
        'class bitfake {\n' +
        '    readVenue (exchange: any, methodName: string) {\n' +
        '        const names = [ "alpha", "beta" ];\n' +
        '        const exId = exchange["id"];\n' +
        '        for (let i = 0; i < names.length; i++) {\n' +
        '            if (names[i] === methodName && exId === methodName) { return exchange.has[methodName]; }\n' +
        '        }\n' +
        '        return undefined;\n' +
        '    }\n' +
        '}\n';

    let testOut: string;
    let venueOut: string;

    beforeAll(() => {
        fs.mkdirSync(path.dirname(TEST_FIXTURE), { recursive: true });
        fs.mkdirSync(path.dirname(VENUE_FIXTURE), { recursive: true });
        fs.writeFileSync(TEST_FIXTURE, testSource);
        fs.writeFileSync(VENUE_FIXTURE, venueSource);
        const t = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });
        t.javaTranspiler.javaDeclaredLocalTypeResolver = (decl: any) => {
            const name = decl?.name?.text;
            if (name === 'names') { return 'java.util.List<String>'; }
            if (name === 'rawList') { return 'java.util.List<Object>'; }
            if (name === 'envMap') { return 'java.util.Map<String, String>'; }
            if (name === 'marketMap') { return 'java.util.Map<String, Object>'; }
            if (name === 'nextI') { return 'Long'; }
            return undefined;
        };
        testOut = t.transpileJavaByPath(TEST_FIXTURE).content;
        venueOut = t.transpileJavaByPath(VENUE_FIXTURE).content;
    });

    afterAll(() => {
        fs.rmSync(TMP, { recursive: true, force: true });
    });

    test('test-tier exchange and this map fields emit native Map.get', () => {
        expect(testOut).toContain('(exchange.has == null ? null : exchange.has.get("fetchTicker"))');
        expect(testOut).toContain('(exchange.has == null || methodName == null ? null : exchange.has.get(methodName))');
        expect(testOut).toContain('(exchange.has == null || !(dynKey instanceof String) ? null : exchange.has.get(dynKey))');
        expect(testOut).toContain('(this.skippedMethods == null || methodName == null ? null : this.skippedMethods.get(methodName))');
        expect(testOut).toContain('exchange.markets.get((keys == null || i < 0 || i >= keys.size() ? null : keys.get(i)))');
        expect(testOut).not.toContain('Helpers.GetValue(exchange.has');
        expect(testOut).not.toContain('Helpers.GetValue(exchange.markets');
    });

    test('test-tier declared List and Map<String, String> reads emit native get without GetValue', () => {
        expect(testOut).toContain('(names == null || i < 0 || i >= names.size() ? null : names.get(i))');
        expect(testOut).toContain('(rawList == null || rawList.size() < 1 ? null : rawList.get(rawList.size() - 1))');
        expect(testOut).toContain('(rawList == null || 0 >= rawList.size() ? null : rawList.get(0))');
        expect(testOut).toContain('(rawList == null || nextI == null || nextI.intValue() < 0 || nextI.intValue() >= rawList.size() ? null : rawList.get(nextI.intValue()))');
        expect(testOut).toContain('(rawList == null || ((int) (i - 1L)) < 0 || ((int) (i - 1L)) >= rawList.size() ? null : rawList.get(((int) (i - 1L))))');
        expect(testOut).toContain('(envMap == null ? null : envMap.get("HOME"))');
        expect(testOut).toContain('(marketMap == null || !(rawKey instanceof String) ? null : marketMap.get(rawKey))');
        expect(testOut).toContain('Object exId = exchange.id;');
        expect(testOut).not.toContain('Helpers.GetValue(names');
        expect(testOut).not.toContain('Helpers.GetValue(envMap');
        expect(testOut).not.toContain('Helpers.GetValue(marketMap');
        expect(testOut).not.toContain('Helpers.GetValue(exchange, "id")');
    });

    test('unproven fields, untyped indices, and non-test-tier files keep Helpers.GetValue', () => {
        expect(testOut).toContain('return Helpers.GetValue(this.skippedMethods, methodName);');
        expect(testOut).toContain('return Helpers.GetValue(rawList, idxObj);');
        expect(testOut).toContain('return Helpers.GetValue(exchange.unknownField, "x");');
        expect(venueOut).toContain('Helpers.GetValue(names, i)');
        expect(venueOut).toContain('Helpers.GetValue(exchange.has, methodName)');
        expect(venueOut).toContain('Helpers.GetValue(exchange, "id")');
    });
});
