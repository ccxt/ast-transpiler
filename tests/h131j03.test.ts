import { Transpiler } from '../src/transpiler';
import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

const newJavaTranspiler = (): Transpiler => new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });

const ERRORS_TS = 'export class BaseError extends Error {}\n' +
    'export class OperationFailed extends BaseError {}\n' +
    'export class OnMaintenance extends OperationFailed {}\n' +
    'export class NotSupported extends BaseError {}\n';

const writeTree = (files: Record<string, string>): string => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h131j03-'));
    for (const [rel, content] of Object.entries(files)) {
        const full = path.join(root, rel);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content);
    }
    return root;
};

describe('H131-J03 Java test-tier native string/type/math helpers', () => {
    test('isInstance uses native instanceof for ccxt error aliases, getRootException, and isTemporaryFailure catch cause', () => {
        const root = writeTree({
            'ts/src/base/errors.ts': ERRORS_TS,
            'ts/ccxt.ts': 'export * from "./src/base/errors.js";\n',
            'ts/src/test/Exchange/base/test.sharedMethods.ts':
                'import { OperationFailed, OnMaintenance } from "../../../base/errors.js";\n' +
                'function isTemporaryFailure (e: any) {\n' +
                '    return (e instanceof OperationFailed) && (!(e instanceof OnMaintenance));\n' +
                '}\n' +
                'export default { isTemporaryFailure };\n',
            'ts/src/test/tests.helpers.ts':
                'export function getRootException (e: any): any { return e; }\n' +
                'export async function runAsync (): Promise<void> {}\n',
            'ts/src/test/tests.ts':
                'import * as ccxt from "../../ccxt.js";\n' +
                'import testSharedMethods from "./Exchange/base/test.sharedMethods.js";\n' +
                'import { getRootException, runAsync } from "./tests.helpers.js";\n' +
                'const NotSupported = ccxt.NotSupported;\n' +
                'class T {\n' +
                '    async check () {\n' +
                '        try {\n' +
                '            await runAsync ();\n' +
                '        } catch (ex) {\n' +
                '            const e = getRootException (ex);\n' +
                '            const a = (e instanceof NotSupported);\n' +
                '            return a;\n' +
                '        }\n' +
                '        try {\n' +
                '            await runAsync ();\n' +
                '        } catch (e) {\n' +
                '            if (!testSharedMethods.isTemporaryFailure (e)) {\n' +
                '                throw e;\n' +
                '            }\n' +
                '            return (e instanceof NotSupported);\n' +
                '        }\n' +
                '        return false;\n' +
                '    }\n' +
                '}\n',
        });
        try {
            const tr = newJavaTranspiler();
            const sharedOut = tr.transpileJavaByPath(path.join(root, 'ts/src/test/Exchange/base/test.sharedMethods.ts')).content;
            expect(sharedOut).toContain('(e instanceof OperationFailed)');
            expect(sharedOut).toContain('(e instanceof OnMaintenance)');
            expect(sharedOut).not.toContain('Helpers.isInstance');

            const mainOut = tr.transpileJavaByPath(path.join(root, 'ts/src/test/tests.ts')).content;
            expect(mainOut).toContain('(e instanceof NotSupported)');
            expect(mainOut).toContain('Throwable eCause =');
            expect(mainOut).toContain('testSharedMethods.isTemporaryFailure(eCause)');
            expect(mainOut).toContain('(eCause instanceof NotSupported)');
            expect(mainOut).not.toContain('Helpers.isInstance');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    test('negative: non-error class keeps Helpers.isInstance', () => {
        const tr = newJavaTranspiler();
        const out = tr.transpileJava('class Foo {}\nfunction f (e: any) { return e instanceof Foo; }').content;
        expect(out).toContain('Helpers.isInstance(e, Foo.class)');
    });

    test('split and replace emit native String methods on guarded String-declared test locals', () => {
        const root = writeTree({
            'ts/src/test/tests.ts':
                'class T {\n' +
                '    run (methodArgv: any) {\n' +
                '        if (methodArgv !== undefined) {\n' +
                '            const parts = methodArgv.split (",");\n' +
                '            let item = parts[0];\n' +
                '            item = item.replace ("()", "");\n' +
                '            return item;\n' +
                '        }\n' +
                '        return "";\n' +
                '    }\n' +
                '}\n',
        });
        try {
            const tr = newJavaTranspiler();
            const printer: any = tr.javaTranspiler;
            const prevParam = printer.printParameterType.bind(printer);
            printer.printParameterType = (n: any) => (n?.name?.text === 'methodArgv' ? 'String' : prevParam(n));
            printer.javaDeclaredLocalTypeResolver = (decl: any) => {
                if (decl?.name?.text === 'parts') { return 'java.util.List<String>'; }
                if (decl?.name?.text === 'item') { return 'String'; }
                return undefined;
            };
            const out = tr.transpileJavaByPath(path.join(root, 'ts/src/test/tests.ts')).content;
            expect(out).toContain('methodArgv.split(java.util.regex.Pattern.quote(","))');
            expect(out).toContain('item.replaceFirst(java.util.regex.Pattern.quote("()"), "")');
            expect(out).not.toContain('Helpers.split');
            expect(out).not.toContain('Helpers.replace');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    test('negative: unguarded Object receiver keeps Helpers.split and Helpers.replace', () => {
        const root = writeTree({
            'ts/src/test/tests.ts':
                'class T {\n' +
                '    run (x: any) {\n' +
                '        const a = x.split (",");\n' +
                '        const b = x.replace ("()", "");\n' +
                '        return [ a, b ];\n' +
                '    }\n' +
                '}\n',
        });
        try {
            const tr = newJavaTranspiler();
            const out = tr.transpileJavaByPath(path.join(root, 'ts/src/test/tests.ts')).content;
            expect(out).toContain('Helpers.split');
            expect(out).toContain('Helpers.replace');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    test('toString, divide, and multiply emit native expressions on test-tier numerics', () => {
        const root = writeTree({
            'ts/src/test/Exchange/test.sample.ts':
                'function run (exchange: any, price: number, unknownVal: any) {\n' +
                '    const durationMs = exchange.parseTimeframe ("1m") * 1000;\n' +
                '    const mult = durationMs * 2800;\n' +
                '    const half = 1 / Math.pow (10, price);\n' +
                '    const scaled = price * 1.1;\n' +
                '    const absVal = Math.abs (unknownVal);\n' +
                '    return [ mult, half, scaled, absVal ];\n' +
                '}\n',
        });
        try {
            const tr = newJavaTranspiler();
            const printer: any = tr.javaTranspiler;
            const prevParam = printer.printParameterType.bind(printer);
            printer.printParameterType = (n: any) => (n?.name?.text === 'price' ? 'Double' : prevParam(n));
            printer.javaDeclaredLocalTypeResolver = (decl: any) => {
                if (decl?.name?.text === 'durationMs') { return 'Long'; }
                return undefined;
            };
            const out = tr.transpileJavaByPath(path.join(root, 'ts/src/test/Exchange/test.sample.ts')).content;
            expect(out).toContain('(exchange.parseTimeframe("1m") * 1000L)');
            expect(out).toContain('(durationMs * 2800L)');
            expect(out).toContain('(1.0 / Math.pow(Double.parseDouble(String.valueOf(10)), Double.parseDouble(String.valueOf(price))))');
            expect(out).toContain('(price * 1.1)');
            expect(out).toContain('java.util.Objects.toString(unknownVal, null)');
            expect(out).not.toContain('Helpers.multiply');
            expect(out).not.toContain('Helpers.divide');
            expect(out).not.toContain('Helpers.toString');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    test('negative: untyped test-tier multiply/divide stays on Helpers', () => {
        const root = writeTree({
            'ts/src/test/Exchange/test.neg.ts':
                'function run (a: any, b: any) {\n' +
                '    return [ a * b, a / b ];\n' +
                '}\n',
        });
        try {
            const tr = newJavaTranspiler();
            const out = tr.transpileJavaByPath(path.join(root, 'ts/src/test/Exchange/test.neg.ts')).content;
            expect(out).toContain('Helpers.multiply');
            expect(out).toContain('Helpers.divide');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    test('preceding undefined-default numeric guard and typed optional parameter forwarding omit casts', () => {
        const root = writeTree({
            'ts/src/test/Exchange/test.sample2.ts':
                'function inner (price: number, predefinedAmount: any = undefined) {\n' +
                '    return price * 2;\n' +
                '}\n' +
                'function outer (exchange: any, price: number, predefinedAmount: any = undefined) {\n' +
                '    let precision = exchange.safeNumber ({}, "amount");\n' +
                '    if (precision === undefined) {\n' +
                '        precision = 0.001;\n' +
                '    }\n' +
                '    const x = price + precision;\n' +
                '    return inner (x, predefinedAmount);\n' +
                '}\n',
        });
        try {
            const tr = newJavaTranspiler();
            const printer: any = tr.javaTranspiler;
            const prevParam = printer.printParameterType.bind(printer);
            printer.printParameterType = (n: any) => (n?.name?.text === 'price' ? 'Double' : prevParam(n));
            const prevOpt = printer.javaOptionalParameterType.bind(printer);
            printer.javaOptionalParameterType = (n: any) => (n?.name?.text === 'predefinedAmount' ? 'Double' : prevOpt(n));
            printer.javaDeclaredLocalTypeResolver = (decl: any) => {
                if (decl?.name?.text === 'precision' || decl?.name?.text === 'x') { return 'Double'; }
                return undefined;
            };
            const out = tr.transpileJavaByPath(path.join(root, 'ts/src/test/Exchange/test.sample2.ts')).content;
            expect(out).toContain('(price + precision)');
            expect(out).toContain('inner(x, predefinedAmount)');
            expect(out).not.toContain('(Double) (predefinedAmount)');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });
});
