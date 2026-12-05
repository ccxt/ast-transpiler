import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

describe('H143-G06 Go untyped scalar/crypto/nil-init locals', () => {
    function makeTranspiler() {
        const t = new Transpiler({ verbose: false, go: { useTypeScriptChecker: true } });
        installCcxtGoLocalTypes(t.goTranspiler);
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoParamTypes(t.goTranspiler);
        return t;
    }

    function transpileFile(relPath: string, source: string): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h143g06-'));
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

    test('ConvertToBigInt locals type as *string and binary Hash calls emit HashBinary []byte', () => {
        const out = transpileFile('ts/src/demo.ts', `
            class demo {
                convertToBigInt (v: any): any { return v; }
                hash (req: any, algo: any, digest: string = 'hex'): any { return req; }
                encode (v: any): string { return v; }
                f (raw: string, sha256: any): any {
                    const big = this.convertToBigInt (raw);
                    const digest = this.hash (this.encode (raw), sha256, 'binary');
                    const hex = this.hash (this.encode (raw), sha256, 'hex');
                    return [ big, digest, hex ];
                }
            }
        `);
        expect(out).toContain('var big *string = this.ConvertToBigInt(raw)');
        expect(out).toContain('var digest []byte = this.HashBinary(this.Encode(raw), sha256)');
        expect(out).not.toContain('var big any');
        expect(out).not.toContain('var digest any');
        expect(out).not.toContain('this.Hash(this.Encode(raw), sha256, "binary")');
    });

    test('BaseQuote native concat locals type as string when never nil and *string when guarded-rebound', () => {
        const out = transpileFile('ts/src/demo.ts', `
            type Str = string | undefined;
            type Dict = { [key: string]: any };
            class demo {
                safeString (obj: any, key: string): Str { return undefined; }
                pureUrl (isPrivate: boolean): Dict {
                    const apiUrl = this.safeString ({}, 'api');
                    if (apiUrl === undefined) {
                        throw new Error ('no url');
                    }
                    const path = 'v1/orders';
                    const query = 'a=1';
                    let url = apiUrl + '/' + path;
                    if (isPrivate) {
                        url = apiUrl + '/' + path + '?' + query;
                    }
                    return { 'url': url };
                }
                marketSymbol (market: Dict, swap: boolean): Dict {
                    const base = this.safeString (market, 'base');
                    const quote = this.safeString (market, 'quote');
                    const settle = this.safeString (market, 'settle');
                    if ((base === undefined) || (quote === undefined)) {
                        return {};
                    }
                    let symbol: string = base + '/' + quote;
                    if (swap) {
                        symbol = base + '/' + quote + ':' + settle;
                    }
                    return { 'symbol': symbol };
                }
            }
        `);
        expect(out).toContain('var url string = *apiUrl + "/" + path');
        expect(out).toContain('symbolStr := *base + "/" + *quote');
        expect(out).toContain('var symbol *string = &symbolStr');
        expect(out).toContain('symbol = &symbolStr2');
        expect(out).not.toContain('var url any');
        expect(out).not.toContain('var symbol any');
    });

    test('ZeroInt locals type as int64, float64, or *float64 based on writes', () => {
        const out = transpileFile('ts/src/demo.ts', `
            type Int = number | undefined;
            type Num = number | undefined;
            type Dict = { [key: string]: any };
            class demo {
                safeInteger (obj: any, key: string, def?: any): Int { return undefined; }
                safeNumber (obj: any, key: string): Num { return undefined; }
                parseToInt (v: any): number { return 0; }
                f (obj: Dict, flag: boolean): Dict {
                    let feeRate = 0;
                    if (flag) {
                        feeRate = this.parseToInt (obj);
                    }
                    const subOpt = this.safeInteger (obj, 'sub');
                    let subVal: Int = 0;
                    if (subOpt !== undefined) {
                        subVal = subOpt;
                    }
                    let minNotional: Num = 0;
                    const maxN = this.safeNumber (obj, 'max');
                    minNotional = maxN;
                    let minInt: Int = 0;
                    const maxI = this.safeInteger (obj, 'maxI');
                    minInt = maxI;
                    return { 'feeRate': feeRate, 'subVal': subVal, 'minNotional': minNotional, 'minInt': minInt };
                }
            }
        `);
        expect(out).toContain('var feeRate int64 = 0');
        expect(out).toContain('var subVal int64 = 0');
        expect(out).toContain('subVal = *subOpt');
        expect(out).toContain('minNotionalInit := float64(0)');
        expect(out).toContain('var minNotional *float64 = &minNotionalInit');
        expect(out).toContain('minIntInit := int64(0)');
        expect(out).toContain('var minInt *int64 = &minIntInit');
        expect(out).not.toContain('var feeRate any');
        expect(out).not.toContain('var subVal any');
        expect(out).not.toContain('var minNotional any');
        expect(out).not.toContain('var minInt any');
    });

    test('NilInit bool, string, and int locals type cleanly as *bool, *string, *int64', () => {
        const out = transpileFile('ts/src/demo.ts', `
            type Bool = boolean | undefined;
            type Str = string | undefined;
            type Int = number | undefined;
            type Dict = { [key: string]: any };
            class demo {
                safeString (obj: any, key: string): Str { return undefined; }
                safeMarketStructure (obj: Dict): Dict { return obj; }
                f (obj: Dict, contract: boolean, flag: boolean): Dict {
                    const base = this.safeString (obj, 'base');
                    const quote = this.safeString (obj, 'quote');
                    const settle = this.safeString (obj, 'settle');
                    let linear: Bool = undefined;
                    let inverse: Bool = undefined;
                    let active: Bool = undefined;
                    let direction: Str = undefined;
                    let orderFlag: Int = undefined;
                    if (contract) {
                        inverse = (base === settle);
                        linear = !inverse;
                        active = false;
                        direction = flag ? 'in' : 'out';
                        orderFlag = 64;
                    }
                    let sub: Str = undefined;
                    if (linear === true) {
                        sub = 'linear';
                    }
                    return this.safeMarketStructure ({ 'linear': linear, 'inverse': inverse, 'active': active, 'direction': direction, 'orderFlag': orderFlag, 'sub': sub });
                }
            }
        `);
        expect(out).toContain('var linear *bool = nil');
        expect(out).toContain('var inverse *bool = nil');
        expect(out).toContain('var active *bool = nil');
        expect(out).toContain('var direction *string = nil');
        expect(out).toContain('var orderFlag *int64 = nil');
        expect(out).toContain('if linear != nil && *linear == true {');
        expect(out).toContain('orderFlagVal := int64(64)');
        expect(out).toContain('orderFlag = &orderFlagVal');
        expect(out).not.toContain('var linear any');
        expect(out).not.toContain('var inverse any');
        expect(out).not.toContain('var active any');
        expect(out).not.toContain('var direction any');
        expect(out).not.toContain('var orderFlag any');
    });

    test('negative: HandleOption, ParseJson, mixed nil-init, and ternary writes stay any without IIFE blobs', () => {
        const out = transpileFile('ts/src/demo.ts', `
            type Bool = boolean | undefined;
            type Int = number | undefined;
            type Dict = { [key: string]: any };
            class demo {
                handleOption (m: string, o: string, d?: any): any { return d; }
                parseJson (s: any): any { return s; }
                safeInteger (obj: any, key: string): Int { return undefined; }
                f (raw: string, cond: boolean, obj: Dict, timeout: number): Dict {
                    const opt = this.handleOption ('fetchOrderBook', 'precision', 'R0');
                    const parsed = this.parseJson (raw);
                    let mixed: any = undefined;
                    if (cond) {
                        mixed = 'abc';
                    } else {
                        mixed = 123;
                    }
                    const rawInt = this.safeInteger (obj, 't');
                    let internal: Bool = undefined;
                    if (rawInt !== undefined) {
                        internal = (rawInt !== 0) ? true : false;
                    }
                    let triggerAfter = 0;
                    if (timeout > 0) {
                        triggerAfter = (timeout > 900000) ? 900000 : timeout;
                    }
                    return { 'opt': opt, 'parsed': parsed, 'mixed': mixed, 'internal': internal, 'triggerAfter': triggerAfter };
                }
            }
        `);
        expect(out).toContain('var opt any = this.HandleOption(');
        expect(out).toContain('var parsed any = this.ParseJson(raw)');
        expect(out).toContain('var mixed any = nil');
        expect(out).toContain('var internal any = nil');
        expect(out).toContain('var triggerAfter any = 0');
        expect(out).not.toContain('internalBool :=');
        expect(out).not.toContain('func() any');
    });
});
