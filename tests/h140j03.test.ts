import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

const newJavaTranspiler = (): Transpiler => new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });

const writeTree = (files: Record<string, string>): string => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h140j03-'));
    for (const [rel, content] of Object.entries(files)) {
        const full = path.join(root, rel);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content);
    }
    return root;
};

describe('H140-J03 Java test-tier native string concatenation', () => {
    test('test-tier left-anchored String concats emit native + and drop redundant String casts', () => {
        const root = writeTree({
            'ts/src/test/Exchange/test.sample.ts':
                'type Str = string | undefined;\n' +
                'function logTemplate (exchange: any, method: any) { return " <<< " + method; }\n' +
                'function stringValue (v: any): Str { return typeof v === "string" ? v : undefined; }\n' +
                'function ioFileRead (p: string): any { return p; }\n' +
                'function sample (exchange: any, folder: string, targetExchange: any, code: any, market: any, response: any[]) {\n' +
                '    const logText = logTemplate (exchange, "m");\n' +
                '    const a = "code " + code + " not in total";\n' +
                '    const b = exchange.id + " " + market["symbol"] + " missing";\n' +
                '    const c = folder + targetExchange + ".json";\n' +
                '    const d = ioFileRead (folder + targetExchange);\n' +
                '    const e = stringValue (code) + " val " + stringValue (targetExchange) + logText;\n' +
                '    const f = exchange.id + " returned " + response.length + " items";\n' +
                '    const g = "(" + exchange.json (market) + ")";\n' +
                '    return [ a, b, c, d, e, f, g ];\n' +
                '}\n',
        });
        try {
            const tr = newJavaTranspiler();
            const out = tr.transpileJavaByPath(path.join(root, 'ts/src/test/Exchange/test.sample.ts')).content;
            expect(out).toContain('(("code " + code) + " not in total")');
            expect(out).toContain('(((exchange.id + " ") + Helpers.GetValue(market, "symbol")) + " missing")');
            expect(out).toContain('((folder + targetExchange) + ".json")');
            expect(out).toContain('ioFileRead((folder + targetExchange))');
            expect(out).not.toContain('ioFileRead((String)');
            expect(out).toContain('(((stringValue(code) + " val ") + stringValue(targetExchange)) + logText)');
            expect(out).toContain('(((exchange.id + " returned ") + ((java.util.List<?>)response).size()) + " items")');
            expect(out).toContain('(("(" + exchange.json(market)) + ")")');
            expect(out).not.toContain('Helpers.add(');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    test('negative: unproven left operand, ternary right operand, optional chain, and non-test-tier files keep Helpers.add', () => {
        const root = writeTree({
            'ts/src/test/Exchange/test.neg.ts':
                'function neg (a: any, n: number, cond: boolean, d: any) {\n' +
                '    const x = a + " msg";\n' +
                '    const y = n + " msg";\n' +
                '    const z = "pre " + (cond ? a : "b");\n' +
                '    const w = "pre " + d?.type;\n' +
                '    return [ x, y, z, w ];\n' +
                '}\n',
            'ts/src/bitfake.ts':
                'class bitfake {\n' +
                '    check (exchange: any, code: any) {\n' +
                '        const a = "code " + code;\n' +
                '        const b = exchange.id + " msg";\n' +
                '        return [ a, b ];\n' +
                '    }\n' +
                '}\n',
        });
        try {
            const tr = newJavaTranspiler();
            const testNeg = tr.transpileJavaByPath(path.join(root, 'ts/src/test/Exchange/test.neg.ts')).content;
            expect(testNeg).toContain('Helpers.add(a, " msg")');
            expect(testNeg).toContain('Helpers.add(n, " msg")');
            expect(testNeg).toContain('Helpers.add("pre ",');
            expect(testNeg).toContain('Helpers.add("pre ", d.type)');

            const venueOut = tr.transpileJavaByPath(path.join(root, 'ts/src/bitfake.ts')).content;
            expect(venueOut).toContain('Helpers.add("code ", code)');
            expect(venueOut).toContain('Helpers.add(exchange.id, " msg")');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });
});
