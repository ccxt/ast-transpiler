import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

describe('Go test helper native typing (Subtract, mathAbs, Contains, GetArgMap)', () => {
    function makeTranspiler() {
        const t = new Transpiler({ verbose: false, go: { useTypeScriptChecker: true } });
        installCcxtGoLocalTypes(t.goTranspiler);
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoParamTypes(t.goTranspiler);
        return t;
    }

    function transpileTestFile(relPath: string, source: string): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h140g05-'));
        try {
            const file = path.join(dir, relPath);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, source);
            const t = makeTranspiler();
            return t.transpileGoByPath(file).content;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    test('exchange.parse8601 + assert(false) guard + Math.abs emits native subtraction, math.Abs, and >=', () => {
        const out = transpileTestFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
            type Int = number | undefined;
            function assert (cond: any, msg?: any): void {}
            class Exchange {
                parse8601 (dt: any): Int { return undefined; }
                safeInteger (o: any, k: string): Int { return undefined; }
                iso8601 (ts: any): string | undefined { return undefined; }
            }
            function assertTimestampAndDatetime (exchange: Exchange, entry: any, dt: any) {
                const dtParsed = exchange.parse8601 (dt);
                const tsMs = exchange.safeInteger (entry, 'timestamp');
                if (dtParsed === undefined) {
                    assert (false, 'datetime is not parseable: ' + dt);
                }
                if (tsMs !== undefined) {
                    const diff = Math.abs (dtParsed - tsMs);
                    if (diff >= 500) {
                        assert (false, exchange.iso8601 (dtParsed));
                    }
                }
            }
        `);
        expect(out).toContain('import "math"');
        expect(out).toContain('var dtParsed *int64 = exchange.Parse8601(dt)');
        expect(out).toContain('if dtParsed == nil {');
        expect(out).toContain('var diff float64 = math.Abs(float64(*dtParsed - *tsMs))');
        expect(out).toContain('if diff >= 500 {');
        expect(out).not.toContain('Subtract(');
        expect(out).not.toContain('mathAbs(');
        expect(out).not.toContain('IsGreaterThanOrEqual(');
    });

    test('negative: unguarded parse8601 pointer and untyped Math.abs keep helpers', () => {
        const out = transpileTestFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
            type Int = number | undefined;
            function log (m: any): void {}
            class Exchange {
                parse8601 (dt: any): Int { return undefined; }
                safeInteger (o: any, k: string): Int { return undefined; }
            }
            function unguarded (exchange: Exchange, entry: any, dt: any, raw: any) {
                const dtParsed = exchange.parse8601 (dt);
                const tsMs = exchange.safeInteger (entry, 'timestamp');
                if (dtParsed === undefined) {
                    log ('missing');
                }
                if (tsMs !== undefined) {
                    const diff = Math.abs (dtParsed - tsMs);
                    const rawAbs = Math.abs (raw);
                    return [ diff, rawAbs ];
                }
                return undefined;
            }
        `);
        expect(out).toContain('Subtract(dtParsed, tsMs)');
        expect(out).toContain('mathAbs(Subtract(dtParsed, tsMs))');
        expect(out).toContain('mathAbs(raw)');
    });

    test('string.includes on proven strings emits strings.Contains without EvalTruthy or Contains helper', () => {
        const out = transpileTestFile('ts/src/test/Exchange/base/test.ticker.ts', `
            function testTicker (method: any) {
                const emptyAllowedFor: any[] = [];
                if (!(method.toString ().includes ('BidsAsks'))) {
                    emptyAllowedFor.push ('bid');
                }
                return emptyAllowedFor;
            }
        `);
        expect(out).toContain('import "strings"');
        expect(out).toContain('strings.Contains(ToString(method), "BidsAsks")');
        expect(out).not.toMatch(/(?<![.\w])Contains\(/);
        expect(out).not.toContain('EvalTruthy(');
    });

    test('negative: includes on untyped any operands keeps Contains helper', () => {
        const out = transpileTestFile('ts/src/test/Exchange/base/test.ticker.ts', `
            function checkAny (a: any, b: any) {
                return a.includes (b);
            }
        `);
        expect(out).toContain('Contains(a, b)');
        expect(out).not.toContain('strings.Contains(');
    });

    test('non-exported top-level async test helper with trailing empty dict default emits map[string]any without GetArgMap', () => {
        const out = transpileTestFile('ts/src/test/Exchange/test.fetchTickers.ts', `
            class Exchange {
                async fetchTickers (symbols: any, params?: any): Promise<any> { return {}; }
            }
            async function testFetchTickers (exchange: Exchange, skippedProperties: object, symbol: string) {
                const a = fetchTickersHelperTest (exchange, skippedProperties, undefined);
                const b = fetchTickersHelperTest (exchange, skippedProperties, [ symbol ]);
                return [ a, b ];
            }
            async function fetchTickersHelperTest (exchange: Exchange, skippedProperties: object, argSymbols: any, argParams = {}) {
                return await exchange.fetchTickers (argSymbols, argParams);
            }
            export default testFetchTickers;
        `);
        // H141-G05 concretely types fetchTickersHelperTest argSymbols as []string
        expect(out).toContain('func FetchTickersHelperTest(exchange any, skippedProperties any, argSymbols []string, argParams map[string]any) <-chan any');
        expect(out).toContain('go fetchTickersHelperTestBody(ch, exchange, skippedProperties, argSymbols, argParams)');
        expect(out).toContain('func fetchTickersHelperTestBody(ch chan any, exchange any, skippedProperties any, argSymbols []string, argParams map[string]any) any');
        expect(out).toContain('FetchTickersHelperTest(exchange, skippedProperties, nil, map[string]any{})');
        expect(out).toContain('FetchTickersHelperTest(exchange, skippedProperties, []string{symbol}, map[string]any{})');
        expect(out).not.toContain('GetArgMap(');
        expect(out).not.toContain('optionalArgs');
    });

    test('negative: exported test function or explicit any trailing map default keeps optionalArgs', () => {
        const out = transpileTestFile('ts/src/test/Exchange/test.exported.ts', `
            function exportedHelper (x: any, params = {}) {
                return [ x, params ];
            }
            function anyParamHelper (x: any, params: any = {}) {
                return [ x, params ];
            }
            function caller (x: any) {
                return anyParamHelper (x);
            }
            export default exportedHelper;
        `);
        expect(out).toContain('func ExportedHelper(x any, optionalArgs ...any) any');
        expect(out).toContain('func AnyParamHelper(x any, optionalArgs ...any) any');
    });
});
