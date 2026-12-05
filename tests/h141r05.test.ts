import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

describe('H141-R05: test-tier native starts_with and in_op emission', () => {
    const run = (files: { [rel: string]: string }, target: string, enableFlag = true) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astfx-h141r05-'));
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

    const exchangeStub = 'export interface Dict { [key: string]: any }\n'
        + 'export default class Exchange {\n'
        + '    options: Dict = {};\n'
        + '    has: Dict = {};\n'
        + '    currencies: Dict = {};\n'
        + '    markets: Dict = {};\n'
        + '    urls: Dict = {};\n'
        + '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n'
        + '    extend (...args: any[]): any { return {}; }\n'
        + '    clone (o: any): any { return o; }\n'
        + '}\n';

    test('test-tier startsWith with literal, local, concat, and toString emits native str::starts_with without helper', () => {
        const testFile = 'function checkPrefix (storedOutput: any, request: any) {\n'
            + "    if ((storedOutput.startsWith ('{') === true) || (storedOutput.startsWith ('[') === true)) {\n"
            + '        return true;\n'
            + '    }\n'
            + "    const id = 'CCXT';\n"
            + "    const clientOrderId = request['clientOrderId'];\n"
            + "    const a = clientOrderId.startsWith (id + '-');\n"
            + '    const b = clientOrderId.startsWith (id) === true;\n'
            + '    const c = clientOrderId.startsWith (id.toString ()) === true;\n'
            + '    return a && b && c;\n'
            + '}\n';
        const files = { 'ts/src/test/tests.ts': testFile };
        const on = run(files, 'ts/src/test/tests.ts', true);
        const off = run(files, 'ts/src/test/tests.ts', false);
        expect(on).toContain('storedOutput.as_str().unwrap_or("").starts_with("{")');
        expect(on).toContain('storedOutput.as_str().unwrap_or("").starts_with("[")');
        expect(on).toContain('matches!(clientOrderId.as_str(), Some(__h) if __h.starts_with(format!("{}{}", id, "-").as_str()))');
        expect(on).toContain('matches!((clientOrderId.as_str(), id.as_str()), (Some(__h), Some(__p)) if __h.starts_with(__p))');
        expect(on).toContain('matches!(clientOrderId.as_str(), Some(__h) if __h.starts_with(format!("{}", id).as_str()))');
        expect(on).not.toContain('starts_with(&');
        expect(off).toContain('starts_with(&');
    });

    test('test-tier in operator with literal and dynamic keys emits native Dict::contains_key without in_op', () => {
        const testFile = "import Exchange from '../../base/Exchange.js';\n"
            + 'function checkIn (exchange: Exchange, skippedProperties: object, code: any) {\n'
            + "    if (!('networks' in skippedProperties)) {\n"
            + "        const totalDict = exchange.safeDict (skippedProperties, 'total', {});\n"
            + '        const hasCode = code in totalDict;\n'
            + '        const hasKey = code in skippedProperties;\n'
            + '        const hasMkt = code in exchange.markets;\n'
            + '        return hasCode && hasKey && hasMkt;\n'
            + '    }\n'
            + '    return false;\n'
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/test/Exchange/test.sample.ts': testFile };
        const on = run(files, 'ts/src/test/Exchange/test.sample.ts', true);
        const off = run(files, 'ts/src/test/Exchange/test.sample.ts', false);
        expect(on).toContain('matches!(&skippedProperties, Value::Dict(__d) if __d.contains_key("networks"))');
        expect(on).toContain('matches!((&totalDict, &code), (Value::Dict(__d), Value::Str(__k)) if __d.contains_key(__k.as_ref()))');
        expect(on).toContain('matches!((&skippedProperties, &code), (Value::Dict(__d), Value::Str(__k)) if __d.contains_key(__k.as_ref()))');
        expect(on).toContain('matches!((&exchange.markets, &code), (Value::Dict(__d), Value::Str(__k)) if __d.contains_key(__k.as_ref()))');
        expect(on).not.toContain('in_op(');
        expect(off).toContain('in_op(');
    });

    test('test-tier in operator on statically array-typed receiver keeps in_op helper (negative)', () => {
        const testFile = 'function checkArr (items: string[], k: any) {\n'
            + '    return k in items;\n'
            + '}\n';
        const files = { 'ts/src/test/base/test.arr.ts': testFile };
        const on = run(files, 'ts/src/test/base/test.arr.ts', true);
        expect(on).toContain('in_op(&items, &k)');
    });

    test('non-test untyped startsWith and in keep helpers (negative)', () => {
        const t = new Transpiler({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        (t.rustTranspiler as any).rustTestNativeHelpers = true;
        const out = t.transpileRust(
            'function f (a: any, b: any) {\n'
            + '    const s = a.startsWith(b);\n'
            + '    const i = b in a;\n'
            + '    return [ s, i ];\n'
            + '}',
        ).content;
        expect(out).toContain('starts_with(&a, &b)');
        expect(out).toContain('in_op(&a, &b)');
    });
});
