import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

describe('H141-R06: test-tier concrete equality emission without is_equal', () => {
    const run = (files: { [rel: string]: string }, target: string, enableFlag = true) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astfx-h141r06-'));
        try {
            for (const [ rel, body ] of Object.entries(files)) {
                const full = path.join(root, rel);
                fs.mkdirSync(path.dirname(full), { recursive: true });
                fs.writeFileSync(full, body);
            }
            const t = new Transpiler({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            if (enableFlag) {
                (t.rustTranspiler as any).rustTestNativeHelpers = true;
            }
            return t.transpileRustByPath(path.join(root, target)).content;
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };

    const exchangeStub = 'export class ArrayCacheBySymbolById {}\n'
        + 'export default class Exchange {\n'
        + '    orders: ArrayCacheBySymbolById | undefined = undefined;\n'
        + '    has: any = {};\n'
        + '    safeValue (o: any, k: any, d: any = undefined): any { return o; }\n'
        + '    safeBool (o: any, k: any, d: any = undefined): any { return o; }\n'
        + '    safeString (o: any, k: any, d: any = undefined): string | undefined { return undefined; }\n'
        + '}\n';

    test('test-tier literal equalities (bool, int, float, numeric string, class-prop null) emit concrete == without is_equal', () => {
        const testFile = "import Exchange from '../../base/Exchange.js';\n"
            + 'function checkLiterals (exchange: Exchange, dict: any) {\n'
            + "    const a = exchange.safeValue (dict, 'i') === 1;\n"
            + "    const b = exchange.safeValue (dict, 'f') === 0.123;\n"
            + "    const c = exchange.safeValue (dict, 'flag') === true;\n"
            + "    const d = exchange.safeBool (exchange.has, 'spot', false) !== true;\n"
            + "    const e = exchange.safeValue (dict, 'strNum') === '3';\n"
            + '    const f = exchange.orders === undefined;\n'
            + '    return [ a, b, c, d, e, f ];\n'
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/test/base/test.eqLiterals.ts': testFile };
        const on = run(files, 'ts/src/test/base/test.eqLiterals.ts', true);
        const off = run(files, 'ts/src/test/base/test.eqLiterals.ts', false);
        expect(on).toContain('.as_f64() == Some(1.0)');
        expect(on).toContain('.as_f64() == Some(0.123)');
        expect(on).toContain('.as_bool() == Some(true)');
        expect(on).toContain('safe_bool_k_opt(exchange.has, "spot", &[Value::Bool(false)]).unwrap_or(false) != true');
        expect(on).toContain('.as_str() == Some("3")');
        expect(on).toContain('exchange.orders == Value::Null');
        expect(on).not.toContain('is_equal(');
        expect(off).toContain('is_equal(');
    });

    test('test-tier non-literal Value equalities and conditions emit concrete == / != without is_equal', () => {
        const testFile = "import Exchange from '../base/Exchange.js';\n"
            + 'function checkValues (exchange: Exchange, a: any, b: any, rateLimit: any, expected: string) {\n'
            + '    const same = a === b;\n'
            + '    const diff = a !== b;\n'
            + '    const ratio = a === 1 / rateLimit;\n'
            + "    const tagMatch = exchange.safeString (a, 'id') === expected;\n"
            + '    if (a === true && b !== false) {\n'
            + '        return [ same, diff, ratio, tagMatch ];\n'
            + '    }\n'
            + '    return undefined;\n'
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/test/tests.ts': testFile };
        const on = run(files, 'ts/src/test/tests.ts', true);
        const off = run(files, 'ts/src/test/tests.ts', false);
        expect(on).toContain('a == b');
        expect(on).toContain('a != b');
        expect(on).toContain('a.as_bool() == Some(true)');
        expect(on).toContain('b.as_bool() != Some(false)');
        expect(on).toContain('== expected');
        expect(on).not.toContain('is_equal(');
        expect(off).toContain('is_equal(');
    });

    test('negative: library venue code is unaffected by rustTestNativeHelpers flag', () => {
        const venueFile = "import Exchange from './base/Exchange.js';\n"
            + 'export default class demo extends Exchange {\n'
            + '    demoFn (x: any, y: any) {\n'
            + "        if (x === true || x === 1 || x === '3' || x === y) {\n"
            + '            return true;\n'
            + '        }\n'
            + '        return false;\n'
            + '    }\n'
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/demo.ts': venueFile };
        const on = run(files, 'ts/src/demo.ts', true);
        const off = run(files, 'ts/src/demo.ts', false);
        expect(on).toBe(off);
        expect(on).toContain('is_equal(');
    });
});
