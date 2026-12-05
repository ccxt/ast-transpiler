import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

describe('H142-R06: native test-tier bool conditions and assert without is_true', () => {
    const run = (files: { [rel: string]: string }, target: string, enableFlag = true) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astfx-h142r06-'));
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

    const exchangeStub = 'export class Precise {\n'
        + '    static stringEq (a: any, b: any): any { return a === b; }\n'
        + '    static stringGe (a: any, b: any): any { return true; }\n'
        + '}\n'
        + 'export function assert (cond: any, msg?: any): void {}\n'
        + 'export function isSync (): boolean { return false; }\n'
        + 'export function ioFileExists (p: string): boolean { return false; }\n'
        + 'export function getCliArgValue (arg: string): any { return false; }\n'
        + 'export const testSharedMethods = { isTemporaryFailure (e: any): boolean { return false; } };\n'
        + 'export default class Exchange {\n'
        + '    has: any = {};\n'
        + '    inArray (x: any, arr: any): boolean { return false; }\n'
        + '    isEmpty (x: any): boolean { return false; }\n'
        + '    isJsonEncodedObject (x: any): boolean { return false; }\n'
        + '}\n';

    test('test-tier assert and conditions emit native bool without is_true or outer Value::Bool', () => {
        const testFile = "import Exchange, { Precise, assert, isSync, ioFileExists, getCliArgValue, testSharedMethods } from '../../base/Exchange.js';\n"
            + 'function checkConditions (exchange: Exchange, dict: any, flag: any, e: any) {\n'
            + '    const exists = ioFileExists ("keys.json");\n'
            + '    if (!exists) {\n'
            + '        return false;\n'
            + '    }\n'
            + "    assert (dict !== undefined);\n"
            + "    assert (!('maxCapacity' in dict) || exchange.inArray (dict['k'], [ 1, 2 ]));\n"
            + "    assert (!exchange.isEmpty (dict));\n"
            + "    assert (Precise.stringEq ('1.0', '1'), 'precise eq');\n"
            + "    assert (flag, 'flag');\n"
            + "    assert (true);\n"
            + '    const isDifferent = dict !== undefined;\n'
            + '    assert (!isDifferent);\n'
            + '    if (!testSharedMethods.isTemporaryFailure (e)) {\n'
            + '        return false;\n'
            + '    }\n'
            + '    if (isSync () || !getCliArgValue ("--ws")) {\n'
            + '        const combined = Precise.stringGe ("2", "1") && flag;\n'
            + '        return combined;\n'
            + '    }\n'
            + '    return !flag;\n'
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/test/base/test.conds.ts': testFile };
        const on = run(files, 'ts/src/test/base/test.conds.ts', true);
        const off = run(files, 'ts/src/test/base/test.conds.ts', false);
        expect(on).not.toContain('is_true(');
        expect(on).toContain('assert((dict != Value::Null))');
        expect(on).toContain('exchange.inArray(');
        expect(on).toContain('!(exchange.isEmpty(dict.clone()).as_bool() == Some(true))');
        expect(on).toContain('Precise::stringEq(');
        expect(on).toContain('.as_bool() == Some(true)');
        expect(on).toContain('assert((true))');
        expect(on).toContain('if !(exists.as_bool() == Some(true))');
        expect(on).toContain('assert(!isDifferent)');
        expect(on).toContain('if !testSharedMethods.isTemporaryFailure(e)');
        expect(on).toContain('if isSync() || !(getCliArgValue(');
        expect(on).toContain('Value::Bool(');
        expect(off).toContain('is_true(');
    });

    test('negative: library venue code is unaffected by rustTestNativeHelpers flag', () => {
        const venueFile = "import Exchange from './base/Exchange.js';\n"
            + 'export default class demo extends Exchange {\n'
            + '    demoFn (x: any, y: any) {\n'
            + '        if (x && !y) {\n'
            + '            return true;\n'
            + '        }\n'
            + '        return false;\n'
            + '    }\n'
            + '}\n';
        const files = { 'ts/src/base/Exchange.ts': exchangeStub, 'ts/src/demo.ts': venueFile };
        const on = run(files, 'ts/src/demo.ts', true);
        const off = run(files, 'ts/src/demo.ts', false);
        expect(on).toBe(off);
    });
});
