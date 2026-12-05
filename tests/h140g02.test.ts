import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoDictParams } from '../src/goTranspiler';

describe('hx12 H140-G02: Go native isDictionary emission', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h140-g02-'));
    afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

    const transpile = (src: string, relPath = 'ex.ts'): string => {
        const root = fs.mkdtempSync(path.join(tmp, 'case-'));
        const file = path.join(root, relPath);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, src);
        const t: any = new Transpiler({ verbose: false, go: { parser: { NUM_LINES_END_FILE: 0 } } });
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoLocalTypes(t.goTranspiler);
        installCcxtGoDictParams(t.goTranspiler);
        return t.transpileGoByPath(file).content;
    };

    test('lowers exchange this.isDictionary sites (if, else-if, &&, Array.isArray ||) to comma-ok map[string]any', () => {
        const out = transpile(`
            type Dict = { [key: string]: any };
            class ex {
                isDictionary (v: any): boolean { return true; }
                safeValue (o: any, k: any, d: any = undefined): any { return d; }
                safeDict (d: any, k: any, def: any = undefined): any {
                    const value = this.safeValue (d, k, def);
                    if (this.isDictionary (value)) {
                        return value;
                    }
                    return def;
                }
                bithumbLike (response: any): any {
                    if (this.isDictionary (response) && (this.safeValue (response, 'data') !== undefined)) {
                        response = this.safeValue (response, 'data');
                    }
                    if (Array.isArray (response)) {
                        return response;
                    } else if (this.isDictionary (response)) {
                        return response;
                    }
                    return undefined;
                }
                whitebitLike (balance: any): any {
                    if ((balance !== undefined) && this.isDictionary (balance)) {
                        return balance;
                    }
                    return undefined;
                }
                asterLike (values: Dict, key: string): boolean {
                    const value = values[key];
                    const isObj = Array.isArray (value) || this.isDictionary (value);
                    return isObj;
                }
            }
        `);
        expect(out).not.toContain('this.IsDictionary(');
        expect(out).toContain('if dictVal, isDict := value.(map[string]any); isDict && dictVal != nil {');
        expect(out).toContain('if dictVal, isDict := response.(map[string]any); (isDict && dictVal != nil) && (!IsEqual(this.SafeValue(response, "data"), nil)) {');
        expect(out).toContain('} else if dictVal2, isDict2 := response.(map[string]any); isDict2 && dictVal2 != nil {');
        expect(out).toContain('if dictVal, isDict := balance.(map[string]any); (!IsEqual(balance, nil)) && (isDict && dictVal != nil) {');
        expect(out).toContain('dictVal, isDict := value.(map[string]any)');
        expect(out).toContain('var isObj bool = IsArray(value) || (isDict && dictVal != nil)');
    });

    test('lowers test-tier exchange.isDictionary literals, concrete types, asserts, and multi-call expressions', () => {
        const out = transpile(`
            function assert (cond: any, msg: any = undefined) {}
            function testAll (exchange: any, entry: any, entryKeyVal: any, formatKeyVal: any, formatIsEmptyArray: boolean, event: any, storedOutput: any, newOutput: any, exchangeSettings: any, key: string) {
                assert (exchange.isDictionary ({ 'a': 1 }));
                assert (!exchange.isDictionary ([ 1, 2, 3 ]));
                assert (!exchange.isDictionary (null));
                assert (!exchange.isDictionary (undefined));
                assert (!exchange.isDictionary ('str'));
                assert (!exchange.isDictionary (5));
                assert (!exchange.isDictionary (true));
                assert (exchange.isDictionary ({}));
                assert (exchange.isDictionary (exchange.markets), 'markets');
                assert (exchange.isDictionary (entry), 'entry');
                assert (exchange.isDictionary (event) === true, 'event');
                const same_object = exchange.isDictionary (entryKeyVal) && (exchange.isDictionary (formatKeyVal) || formatIsEmptyArray);
                if (exchange.isDictionary (storedOutput) && exchange.isDictionary (newOutput)) {
                    assert (same_object);
                }
                if (!exchange.isDictionary (entry)) {
                    return;
                }
                if (exchange.isDictionary (exchangeSettings[key])) {
                    return;
                }
            }
        `, 'ts/src/test/base/test.isDictionary.ts');
        expect(out).not.toContain('exchange.IsDictionary(');
        expect(out).not.toContain('EvalTruthy(exchange.IsDictionary');
        expect(out).toContain('Assert(true)');
        expect(out).toContain('Assert(!false)');
        expect(out).toContain('assert((exchange.Markets != nil), "markets")');
        expect(out).toContain('dictVal, isDict := entry.(map[string]any)');
        expect(out).toContain('dictVal2, isDict2 := event.(map[string]any)');
        expect(out).toContain('((isDict2 && dictVal2 != nil) == true)');
        expect(out).toContain('var same_object bool = (isDict3 && dictVal3 != nil) && ((isDict4 && dictVal4 != nil) || EvalTruthy(formatIsEmptyArray))');
        expect(out).toContain('if (isDict5 && dictVal5 != nil) && (isDict6 && dictVal6 != nil) {');
        expect(out).toContain('if dictVal7, isDict7 := entry.(map[string]any); !(isDict7 && dictVal7 != nil) {');
        expect(out).toContain('if dictVal8, isDict8 := GetValue(exchangeSettings, key).(map[string]any); isDict8 && dictVal8 != nil {');
    });

    test('avoids local name collisions and folds concrete map/scalar identifiers', () => {
        const out = transpile(`
            type Dict = { [key: string]: any };
            class ex {
                isDictionary (v: any): boolean { return true; }
                f (v: any): boolean {
                    const isDict = true;
                    const dictVal = 1;
                    const m: Dict = {};
                    const s = 'hello';
                    if (this.isDictionary (v) && isDict && (dictVal > 0)) {
                        return this.isDictionary (m) && !this.isDictionary (s);
                    }
                    return false;
                }
            }
        `);
        expect(out).not.toContain('this.IsDictionary(');
        expect(out).toContain('if dictVal2, isDict2 := v.(map[string]any);');
        expect(out).toContain('return (m != nil) && !false');
    });

    test('negative: non-exchange receiver, shadowed any, and short-circuit side-effecting arg keep call', () => {
        const out = transpile(`
            class ex {
                isDictionary (v: any): boolean { return true; }
                nextVal (): any { return {}; }
                keepOther (other: any, v: any): any {
                    if (other.isDictionary (v)) {
                        return 1;
                    }
                    return 0;
                }
                keepShortCircuit (cond: boolean): any {
                    if (cond && this.isDictionary (this.nextVal ())) {
                        return 1;
                    }
                    return 0;
                }
                keepShadowedAny (v: any): any {
                    const any = 1;
                    if (this.isDictionary (v) && (any > 0)) {
                        return 1;
                    }
                    return 0;
                }
            }
        `);
        expect(out).toContain('other.IsDictionary(v)');
        expect(out).toContain('this.IsDictionary(this.NextVal())');
        expect(out).toContain('this.IsDictionary(v)');
    });
});
