import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

describe('H141-R04: test-tier native println! and isNullValue lowering', () => {
    const run = (files: { [rel: string]: string }, target: string, enableFlag = true) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astfx-h141r04-'));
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

    const exchangeStub = 'export default class Exchange {\n'
        + '    id: string = "demo";\n'
        + '    json (v: any): string { return ""; }\n'
        + '}\n';

    const helpersStub = 'export function isNullValue (value: any): boolean { return value === null; }\n';

    test('test-tier console.log emits native println! for 0, 1, and N args without println_val', () => {
        const testFile = "import Exchange from '../../../../ccxt.js';\n"
            + 'function checkLog (exchange: Exchange, symbol: string) {\n'
            + "    const m1 = (exchange.id + ' skipped');\n"
            + '    console.log (m1);\n'
            + "    console.log ('warn: ' + exchange.json ([ symbol ]));\n"
            + '    console.log (m1, symbol);\n'
            + '    console.log ();\n'
            + '}\n';
        const files = {
            'ts/src/ccxt.ts': exchangeStub,
            'ts/src/pro/test/Exchange/test.log.ts': testFile,
            'ts/src/demo.ts': testFile,
        };
        const on = run(files, 'ts/src/pro/test/Exchange/test.log.ts', true);
        const off = run(files, 'ts/src/pro/test/Exchange/test.log.ts', false);
        const lib = run(files, 'ts/src/demo.ts', true);
        expect(on).toContain('println!("{}", m1);');
        expect(on).toContain('println!("{}", Value::Str(format!');
        expect(on).toContain('println!("{} {}", m1, symbol);');
        expect(on).toContain('println!();');
        expect(on).not.toContain('println_val(');
        expect(off).toContain('println_val(&m1);');
        expect(lib).toContain('println_val(&m1);');
    });

    test('test-tier isNullValue emits native == Value::Null in conditions, logicals, ternaries, and values without isNullValue or is_true', () => {
        const testFile = "import { isNullValue } from './tests.helpers.js';\n"
            + 'function checkNull (value: any, a: any, b: any, obj: any) {\n'
            + "    if ((value === undefined) || isNullValue (value) || (value === '')) {\n"
            + '        return true;\n'
            + '    }\n'
            + '    if (isNullValue (a) && isNullValue (b)) {\n'
            + '        return true;\n'
            + '    }\n'
            + '    const sanitized = (isNullValue (a)) ? undefined : a;\n'
            + '    if (obj === undefined) {\n'
            + '        return sanitized;\n'
            + '    } else if (isNullValue (obj)) {\n'
            + '        return false;\n'
            + '    }\n'
            + '    if (!isNullValue (b)) {\n'
            + '        const boxed = isNullValue (value);\n'
            + '        return boxed;\n'
            + '    }\n'
            + '    return false;\n'
            + '}\n';
        const files = {
            'ts/src/test/tests.helpers.ts': helpersStub,
            'ts/src/test/tests.ts': testFile,
            'ts/src/demo.ts': testFile.replace('./tests.helpers.js', './test/tests.helpers.js'),
        };
        const on = run(files, 'ts/src/test/tests.ts', true);
        const off = run(files, 'ts/src/test/tests.ts', false);
        const lib = run(files, 'ts/src/demo.ts', true);
        expect(on).toContain('if (value == Value::Null) || (value == Value::Null) || (value.as_str() == Some(""))');
        expect(on).toContain('if (a == Value::Null) && (b == Value::Null)');
        expect(on).toContain('let mut sanitized: Value = (if (a == Value::Null) { Value::Null } else {');
        expect(on).toContain('else if (obj == Value::Null)');
        expect(on).toContain('if !(b == Value::Null)');
        expect(on).toContain('let mut boxed: Value = Value::Bool(value == Value::Null);');
        expect(on).not.toContain('isNullValue(');
        expect(on).not.toContain('is_true(');
        expect(off).toContain('isNullValue(');
        expect(lib).toContain('isNullValue(');
    });

    test('test-tier isNullValue on concrete non-null local emits false without == Value::Null', () => {
        const testFile = "import { isNullValue } from './tests.helpers.js';\n"
            + 'function checkTyped () {\n'
            + '    const arr: string[] = [];\n'
            + "    arr.push ('a');\n"
            + '    if (isNullValue (arr)) {\n'
            + '        return arr;\n'
            + '    }\n'
            + '    return arr;\n'
            + '}\n';
        const files = {
            'ts/src/test/tests.helpers.ts': helpersStub,
            'ts/src/test/test.typed.ts': testFile,
        };
        const on = run(files, 'ts/src/test/test.typed.ts', true);
        expect(on).toContain('let mut arr: Vec<Value> = Vec::new();');
        expect(on).toContain('if false {');
        expect(on).not.toContain('isNullValue(');
    });
});
