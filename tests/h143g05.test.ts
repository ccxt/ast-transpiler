import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoLocalTypes, installCcxtGoIndexableTypes, installCcxtGoParamTypes, installCcxtGoDictParams, installCcxtGoSignTyping } from '../src/goTranspiler';

function transpileVenue (files: Record<string, string>, entryRel: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h143g05-'));
    try {
        for (const [ rel, content ] of Object.entries(files)) {
            const full = path.join(dir, rel);
            fs.mkdirSync(path.dirname(full), { 'recursive': true });
            fs.writeFileSync(full, content);
        }
        const t = new Transpiler({
            'verbose': false,
            'go': {
                'parser': { 'NUM_LINES_END_FILE': 0 },
            },
        });
        installCcxtGoLocalTypes(t.goTranspiler);
        installCcxtGoIndexableTypes(t.goTranspiler);
        installCcxtGoParamTypes(t.goTranspiler);
        installCcxtGoDictParams(t.goTranspiler);
        installCcxtGoSignTyping(t.goTranspiler);
        return t.transpileGoByPath(path.join(dir, entryRel)).content;
    } finally {
        fs.rmSync(dir, { 'recursive': true, 'force': true });
    }
}

const BASE_PRELUDE = `
type Dict = Record<string, any>;
type Str = string | undefined;
type List = any[];
type implicitReturnType = any;
interface ImplicitAPI {
    publicGetMarkets (params?: {}): Promise<implicitReturnType>;
    privatePostBatch (params?: any): Promise<implicitReturnType>;
}
class Exchange {
    options: Dict = {};
    markets: Dict = {};
    omit (a: any, ...b: any[]): any { return a; }
    extend (...a: any[]): Dict { return {}; }
    extractParams (p: string): any { return []; }
    urlencode (p: any): string { return ''; }
    json (p: any): string { return ''; }
    safeDict (c: any, k: any, d?: any): any { return d; }
    safeDictN (c: any, k: any, d?: any): any { return d; }
    safeList (c: any, k: any, d?: any): any { return d; }
    safeString (c: any, k: any, d?: any): Str { return d; }
    filterByArray (o: any, k: string, v: any, indexed: boolean): any { return o; }
    inArray (v: any, a: any): boolean { return false; }
    isEmpty (v: any): boolean { return false; }
    account (): Dict { return {}; }
    sign (path: string, api: string[] = [ 'public' ], method = 'GET', params: Dict = {}): Dict { return {}; }
}
`;

describe('H143-G05: Go untyped container/safe-reader locals', () => {
    test('positive: dict-only sign() binds params via GetArgMap and types omit local via OmitDict', () => {
        const out = transpileVenue({
            'ts/src/sample.ts': BASE_PRELUDE + `
                interface sample extends ImplicitAPI {}
                class sample extends Exchange {
                    override sign (path: string, api: string[] = [ 'public' ], method = 'GET', params: Dict = {}): Dict {
                        const query = this.omit (params, this.extractParams (path));
                        if (Object.keys (query).length > 0) {
                            return { 'url': this.urlencode (query), 'body': this.json (query) };
                        }
                        return { 'url': path };
                    }
                    async fetchSomething (params: Dict = {}) {
                        return await this.publicGetMarkets (params);
                    }
                }
            `,
        }, 'ts/src/sample.ts');
        expect(out).toContain('var params map[string]any = GetArgMap(optionalArgs, 2, map[string]any{})');
        expect(out).toContain('var query map[string]any = this.OmitDict(params, this.ExtractParams(path))');
        expect(out).not.toContain('var query any =');
        expect(out).not.toContain('MapTyped(');
    });

    test('negative: sign() venue with Array.isArray(params) or array implicit API arg keeps GetArg and any query', () => {
        const outArrCheck = transpileVenue({
            'ts/src/arrsign.ts': BASE_PRELUDE + `
                class arrsign extends Exchange {
                    override sign (path: string, api: string[] = [ 'public' ], method = 'GET', params: Dict = {}): Dict {
                        if (Array.isArray (params)) {
                            return { 'body': this.json (params) };
                        }
                        const query = this.omit (params, this.extractParams (path));
                        return { 'url': this.urlencode (query) };
                    }
                }
            `,
        }, 'ts/src/arrsign.ts');
        expect(outArrCheck).not.toContain('GetArgMap(optionalArgs, 2');
        expect(outArrCheck).toContain('var query any = this.Omit(params');

        const outBatchCall = transpileVenue({
            'ts/src/batchsign.ts': BASE_PRELUDE + `
                interface batchsign extends ImplicitAPI {}
                class batchsign extends Exchange {
                    override sign (path: string, api: string[] = [ 'public' ], method = 'GET', params: Dict = {}): Dict {
                        const query = this.omit (params, this.extractParams (path));
                        return { 'url': this.urlencode (query) };
                    }
                    async cancelBatch (id: string) {
                        return await this.privatePostBatch ([ id ]);
                    }
                }
            `,
        }, 'ts/src/batchsign.ts');
        expect(outBatchCall).not.toContain('GetArgMap(optionalArgs, 2');
        expect(outBatchCall).toContain('var query any = this.Omit(params');
    });

    test('positive and negative: filterByArray literal indexed false/true vs dynamic indexed', () => {
        const out = transpileVenue({
            'ts/src/filter.ts': BASE_PRELUDE + `
                class filter extends Exchange {
                    run (rows: any, symbols: any, indexed: boolean) {
                        const listRes = this.filterByArray (rows, 'symbol', symbols, false);
                        const mapRes = this.filterByArray (rows, 'symbol', symbols, true);
                        const dynRes = this.filterByArray (rows, 'symbol', symbols, indexed);
                        return [ listRes, mapRes, dynRes ];
                    }
                }
            `,
        }, 'ts/src/filter.ts');
        expect(out).toContain('var listRes []any = this.FilterByArrayList(rows, "symbol", symbols)');
        expect(out).toContain('var mapRes map[string]any = this.FilterByArrayDict(rows, "symbol", symbols)');
        expect(out).toContain('var dynRes any = this.FilterByArray(rows, "symbol", symbols, indexed)');
    });

    test('positive and negative: safeDict / safeDictN native comma-ok locals', () => {
        const out = transpileVenue({
            'ts/src/safedict.ts': BASE_PRELUDE + `
                class safedict extends Exchange {
                    run (rawMsg: any) {
                        const message = this.extend ({}, rawMsg);
                        const result = {};
                        const code = this.safeString (message, 'code');
                        const opt = this.safeDict (this.options, 'fees', {});
                        const fallback = this.safeDict (message, 'order', message);
                        const picked = this.safeDictN (message, [ 'd', 'data' ]);
                        let account = this.safeDict (result, code);
                        if (account === undefined) {
                            account = this.extend (this.account (), { 'free': '0' });
                        }
                        const rawEscape = this.safeDict (this.options, 'raw');
                        return [ opt, fallback, this.safeString (picked, 'id'), account, rawEscape ];
                    }
                }
            `,
        }, 'ts/src/safedict.ts');
        expect(out).toContain('var opt map[string]any\n');
        expect(out).toContain('opt, _ = this.Options["fees"].(map[string]any)');
        expect(out).toContain('var fallback map[string]any\n');
        expect(out).toContain('fallback = message');
        expect(out).toContain('var picked map[string]any\n');
        expect(out).toContain('range []string{"d", "data"}');
        expect(out).toContain('var account map[string]any\n');
        expect(out).toContain('if code != nil {');
        // negative: unguarded no-default safeDict on this.options escaping into slice literal stays any
        expect(out).toContain('var rawEscape any = this.SafeDict(this.Options, "raw")');
        expect(out).not.toContain('SafeDictMap(');
    });

    test('positive and negative: safeList native comma-ok on JSON-origin and describe options only', () => {
        const out = transpileVenue({
            'ts/src/safelist.ts': BASE_PRELUDE + `
                interface safelist extends ImplicitAPI {}
                class safelist extends Exchange {
                    describe () {
                        return {
                            'options': {
                                'stablePairs': [ 'BTC-USD', 'ETH-USD' ],
                                'dynamicList': [],
                            },
                        };
                    }
                    mutateDynamic (xs: string[]) {
                        this.options['dynamicList'] = xs;
                    }
                    async fetchItems (params: Dict = {}) {
                        const response = await this.publicGetMarkets (params);
                        const resDict = this.safeDict (response, 'result', {});
                        const items = this.safeList (resDict, 'items', []);
                        const pairs = this.safeList (this.options, 'stablePairs', []);
                        const dyn = this.safeList (this.options, 'dynamicList', []);
                        const fromParams = this.safeList (params, 'ids', []);
                        this.options['saved'] = items;
                        this.options['savedPairs'] = pairs;
                        this.options['savedDyn'] = dyn;
                        this.options['savedParams'] = fromParams;
                        return items;
                    }
                }
            `,
        }, 'ts/src/safelist.ts');
        expect(out).toContain('var items []any\n');
        expect(out).toContain('items, _ = resDict["items"].([]any)');
        expect(out).toContain('var pairs []any\n');
        expect(out).toContain('pairs, _ = this.Options["stablePairs"].([]any)');
        // negative: overwritten this.options key and user params stay any (may hold []string)
        expect(out).toContain('var dyn any = this.SafeList(this.Options, "dynamicList", []any{})');
        expect(out).toContain('var fromParams any = this.SafeList(params, "ids", []any{})');
        expect(out).not.toContain('SafeListTyped(');
        expect(out).not.toContain('SafeListSlice(');
    });

    test('positive and negative: MapLit and SliceLit with as-any and safeDict/safeList rebinds', () => {
        const out = transpileVenue({
            'ts/src/lits.ts': BASE_PRELUDE + `
                interface lits extends ImplicitAPI {}
                class lits extends Exchange {
                    async handleData (flag: boolean) {
                        const response = await this.publicGetMarkets ({});
                        const resDict = this.safeDict (response, 'result', {});
                        let req = { 'action': 'auth' };
                        if (flag) {
                            req = { 'action': 'authenticate', 'data': {} } as any;
                        }
                        let data = {};
                        if (flag) {
                            data = this.safeDict (resDict, 'data', {});
                        }
                        let rows = [];
                        if (flag) {
                            rows = this.safeList (resDict, 'rows', []);
                        }
                        let mixed = {};
                        if (flag) {
                            mixed = [ 1, 2 ];
                        }
                        return [ req, data, rows, mixed ];
                    }
                }
            `,
        }, 'ts/src/lits.ts');
        expect(out).toContain('var req map[string]any = map[string]any{');
        expect(out).toContain('var data map[string]any = map[string]any{}');
        expect(out).toContain('data, _ = resDict["data"].(map[string]any)');
        expect(out).toContain('var rows []any = []any{}');
        expect(out).toContain('rows, _ = resDict["rows"].([]any)');
        // negative: genuinely mixed map/slice local stays any
        expect(out).toContain('var mixed any = map[string]any{}');
    });

    test('negative: nullable tuple params slot stays any and is never passed to OmitDict', () => {
        const out = transpileVenue({
            'ts/src/nullabletuple.ts': BASE_PRELUDE + `
                class nullabletuple extends Exchange {
                    handleOptionIntegerAndParams (params: Dict, methodName: string, optionName: string, defaultValue?: any): any {
                        return [ defaultValue, params ];
                    }
                    run (params: Dict = {}) {
                        const fallback = 100;
                        const [ opt, rest ] = this.handleOptionIntegerAndParams (params, 'createOrder', 'ttl', fallback);
                        const cleaned = this.omit (rest, [ 'ttl' ]);
                        return [ opt, cleaned ];
                    }
                }
            `,
        }, 'ts/src/nullabletuple.ts');
        expect(out).not.toContain('this.OmitDict(rest');
        expect(out).toContain('var cleaned any = this.Omit(rest');
    });
});
