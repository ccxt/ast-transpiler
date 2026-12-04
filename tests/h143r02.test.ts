import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

describe('H143-R02: unboxed Option<bool> safeBool emission', () => {
    const run = (files: { [rel: string]: string }, target: string) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astfx-h143r02-'));
        try {
            for (const [ rel, body ] of Object.entries(files)) {
                const full = path.join(root, rel);
                fs.mkdirSync(path.dirname(full), { recursive: true });
                fs.writeFileSync(full, body);
            }
            const t = new Transpiler({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            (t.rustTranspiler as any).rustTestNativeHelpers = true;
            return t.transpileRustByPath(path.join(root, target)).content;
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };

    const exchangeBase = 'export interface Dict { [key: string]: any }\n'
        + 'export type Str = string | undefined;\n'
        + 'export type Bool = boolean | undefined;\n'
        + 'export default class Exchange {\n'
        + '    options: Dict = {};\n'
        + '    has: Dict = {};\n'
        + '    hold (x: any): any { return x; }\n'
        + '    // METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT\n'
        + '    safeBool (dictionaryOrList: any, key: any, defaultValue: Bool = undefined): Bool { return defaultValue; }\n'
        + '    handleParamBool (params: Dict, paramName: string, defaultValue: Bool = undefined): [Bool, Dict] {\n'
        + '        const value = this.safeBool (params, paramName, defaultValue);\n'
        + '        return [ value, params ];\n'
        + '    }\n'
        + '}\n';

    test('venue truthiness, null checks, nested option default, and return emit safe_bool_opt / safe_bool_k_opt', () => {
        const venue = "import Exchange from './base/Exchange.js';\n"
            + "import type { Dict, Str, Bool } from './base/Exchange.js';\n"
            + 'export default class venue extends Exchange {\n'
            + '    check (market: Dict, key: Str, params: Dict): any {\n'
            + '        const m = this.hold (market);\n'
            + '        if (this.safeBool (m, key, false)) {\n'
            + '            return true;\n'
            + '        }\n'
            + '        if (this.safeBool (m, key) === undefined) {\n'
            + '            return false;\n'
            + '        }\n'
            + "        const fee = this.safeBool (params, 'fee', this.safeBool (this.options, 'fee', true));\n"
            + '        if (!fee) {\n'
            + '            return false;\n'
            + '        }\n'
            + '        return this.safeBool (m, key, true);\n'
            + '    }\n'
            + '}\n';
        const out = run({ 'ts/src/base/Exchange.ts': exchangeBase, 'ts/src/venue.ts': venue }, 'ts/src/venue.ts');
        expect(out).not.toContain('self.safeBool(');
        expect(out).not.toContain('self.safe_bool(');
        expect(out).toContain('self.safe_bool_opt(');
        expect(out).toContain('.unwrap_or(false)');
        expect(out).toContain('.is_none()');
        expect(out).toContain('Value::Bool(self.safe_bool_k_opt(');
        expect(out).toContain('Value::Bool(self.safe_bool_opt(');
    });

    test('base Exchange handleParamBool dynamic-key safeBool with non-literal default uses safe_bool_opt().or()', () => {
        const out = run({ 'ts/src/base/Exchange.ts': exchangeBase }, 'ts/src/base/Exchange.ts');
        expect(out).toContain('self.safe_bool_opt(');
        expect(out).toContain('.or(defaultValue.as_bool())');
        expect(out).not.toContain('self.safeBool(params');
    });

    test('test-tier exchange.safeBool calls emit safe_bool_k_opt and never boxed safeBool', () => {
        const testSrc = "import Exchange from '../../base/Exchange.js';\n"
            + 'function checkTest (exchange: Exchange, market: any) {\n'
            + "    if (exchange.safeBool (exchange.has, 'prediction', false)) {\n"
            + '        return;\n'
            + '    }\n'
            + "    const isDisabled = exchange.safeBool (market, 'disabled', false);\n"
            + '    if (isDisabled) {\n'
            + '        return;\n'
            + '    }\n'
            + "    if (exchange.safeBool (exchange.has, 'fetchTickers', false) !== true) {\n"
            + '        return;\n'
            + '    }\n'
            + "    const optFlag = exchange.safeBool (market, 'active');\n"
            + '    if (optFlag !== undefined) {\n'
            + '        return;\n'
            + '    }\n'
            + '}\n';
        const out = run({ 'ts/src/base/Exchange.ts': exchangeBase, 'ts/src/test/Exchange/test.sample.ts': testSrc }, 'ts/src/test/Exchange/test.sample.ts');
        expect(out).not.toContain('exchange.safeBool(');
        expect(out).not.toContain('exchange.safe_bool(');
        expect(out).toContain('exchange.safe_bool_k_opt(');
        expect(out).toContain('"prediction"');
        expect(out).toContain('"disabled"');
        expect(out).toContain('"fetchTickers"');
        expect(out).toContain('"active"');
    });

    test('negative: tests.safeMethods.ts preserves direct exchange.safeBool calls to test ExchangeBase::safe_bool', () => {
        const safeMethodsSrc = "import Exchange from '../../base/Exchange.js';\n"
            + 'function testSafeBool (exchange: Exchange, inputDict: any) {\n'
            + "    if (exchange.safeBool (inputDict, 'bool') === true) {\n"
            + '        return;\n'
            + '    }\n'
            + '}\n';
        const out = run({ 'ts/src/base/Exchange.ts': exchangeBase, 'ts/src/test/base/tests.safeMethods.ts': safeMethodsSrc }, 'ts/src/test/base/tests.safeMethods.ts');
        expect(out).toContain('exchange.safeBool(');
        expect(out).not.toContain('safe_bool_k_opt');
        expect(out).not.toContain('safe_bool_opt');
    });
});
