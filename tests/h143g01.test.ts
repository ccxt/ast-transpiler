import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

function makeTranspiler () {
    return new Transpiler({
        'verbose': false,
        'go': {
            'parser': { 'NUM_LINES_END_FILE': 0 },
        },
    });
}

function transpileFile (relPath: string, source: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h143g01-'));
    try {
        const file = path.join(dir, relPath);
        fs.mkdirSync(path.dirname(file), { 'recursive': true });
        fs.writeFileSync(file, source);
        const t = makeTranspiler();
        return t.transpileGoByPath(file).content;
    } finally {
        fs.rmSync(dir, { 'recursive': true, 'force': true });
    }
}

describe('H143-G01: Go test native defaults, reflect numeric/int checks, and stdlib ToString', () => {
    test('positive: testMainClass constructor initializes defaults directly without setDefaults', () => {
        const out = transpileFile('ts/src/test/tests.ts', `
            class testMainClass {
                wsTests: boolean = false;
                ext: string = '';
                proxyTestFileName = 'proxies';
                parseCli () {
                    return this.proxyTestFileName;
                }
            }
        `);
        expect(out).toContain('func NewTestMainClass() *testMainClass {');
        expect(out).toContain('ProxyTestFileName: "proxies",');
        expect(out).not.toContain('setDefaults(');
    });

    test('positive: Number.isInteger and typeof === number in test source emit reflect CanInt/CanUint/CanFloat', () => {
        const out = transpileFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
            function assertChecks (entryKeyVal: any, formatKeyVal: any, ts: any, feeObject: Record<string, any>, value: any) {
                const same_numeric = (typeof entryKeyVal === 'number') && (typeof formatKeyVal === 'number');
                assert (typeof ts === 'number', 'not numeric');
                assert (Number.isInteger (ts), 'not int');
                assert (typeof feeObject['cost'] === 'number', 'cost not numeric');
                const isInteger = Number.isInteger (value);
                return same_numeric && isInteger;
            }
        `);
        expect(out).toContain('import "reflect"');
        expect(out).toContain('var same_numeric bool = (reflect.ValueOf(entryKeyVal).CanInt() || reflect.ValueOf(entryKeyVal).CanUint() || reflect.ValueOf(entryKeyVal).CanFloat()) && (reflect.ValueOf(formatKeyVal).CanInt() || reflect.ValueOf(formatKeyVal).CanUint() || reflect.ValueOf(formatKeyVal).CanFloat())');
        expect(out).toContain('assert(reflect.ValueOf(ts).CanInt() || reflect.ValueOf(ts).CanUint() || reflect.ValueOf(ts).CanFloat(), "not numeric")');
        expect(out).toContain('assert(reflect.ValueOf(ts).CanInt() || reflect.ValueOf(ts).CanUint(), "not int")');
        expect(out).toContain('assert(reflect.ValueOf(feeObjectMap["cost"]).CanInt() || reflect.ValueOf(feeObjectMap["cost"]).CanUint() || reflect.ValueOf(feeObjectMap["cost"]).CanFloat(), "cost not numeric")');
        expect(out).toContain('var isInteger bool = reflect.ValueOf(value).CanInt() || reflect.ValueOf(value).CanUint()');
        expect(out).not.toContain('IsNumber(');
        expect(out).not.toContain('IsInt(');
    });

    test('positive: stringValue and assertNewAndStoredOutputInner emit fmt.Sprint / strconv.FormatFloat without ToString', () => {
        const sharedOut = transpileFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
            function stringValue (value: any) {
                let stringVal: string | undefined = undefined;
                if (typeof value === 'string') {
                    stringVal = value;
                } else if (value === undefined) {
                    stringVal = 'undefined';
                } else {
                    stringVal = value.toString ();
                }
                return stringVal;
            }
        `);
        expect(sharedOut).toContain('import "fmt"');
        expect(sharedOut).toContain('stringVal = fmt.Sprint(value)');
        expect(sharedOut).not.toContain('ToString(');

        const mainOut = transpileFile('ts/src/test/tests.ts', `
            class testMainClass {
                assertNewAndStoredOutputInner (sanitizedNewOutput: any, sanitizedStoredOutput: any) {
                    const newOutputString = (sanitizedNewOutput !== undefined) ? sanitizedNewOutput.toString () : 'undefined';
                    const storedOutputString = (sanitizedStoredOutput !== undefined) ? sanitizedStoredOutput.toString () : 'undefined';
                    const messageError = 'output value mismatch:' + newOutputString + ' != ' + storedOutputString;
                    return messageError;
                }
            }
        `);
        expect(mainOut).toContain('import "fmt"');
        expect(mainOut).toContain('import "strconv"');
        expect(mainOut).toContain('newOutputString = strconv.FormatFloat(floatVal, \'f\', -1, 64)');
        expect(mainOut).toContain('newOutputString = fmt.Sprint(sanitizedNewOutput)');
        expect(mainOut).toContain('storedOutputString = fmt.Sprint(sanitizedStoredOutput)');
        expect(mainOut).toContain('var messageError string = "output value mismatch:" + newOutputString + " != " + storedOutputString');
        expect(mainOut).not.toContain('ToString(');
        expect(mainOut).not.toContain('Add(');
    });

    test('negative: non-test exchange class keeps setDefaults, IsNumber, IsInt, and ToString', () => {
        const out = transpileFile('ts/src/sample.ts', `
            class Sample {
                label: string = 'abc';
                check (x: any, v: any) {
                    const n = (typeof x === 'number');
                    const i = Number.isInteger (x);
                    const s = v.toString ();
                    return [ n, i, s ];
                }
            }
        `);
        expect(out).toContain('setDefaults(p)');
        expect(out).toContain('IsNumber(x)');
        expect(out).toContain('IsInt(x)');
        expect(out).toContain('ToString(v)');
    });

    test('negative: impure typeof === number call expression in test source stays IsNumber', () => {
        const out = transpileFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
            function checkCall (exchange: any, entry: any) {
                return typeof exchange.safeValue (entry, 'cost') === 'number';
            }
        `);
        expect(out).toContain('IsNumber(');
    });
});
