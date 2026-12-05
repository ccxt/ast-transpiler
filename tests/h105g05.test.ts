import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn () }));

describe ('go: H105-G05 typed container SafeMapTyped native lowering', () => {
    const transpileFiles = (files: { [rel: string]: string }, entry: string, extraConfig: any = {}): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h105g05-'));
        try {
            for (const [ rel, content ] of Object.entries (files)) {
                const full = path.join (tmp, rel);
                fs.mkdirSync (path.dirname (full), { recursive: true });
                fs.writeFileSync (full, content);
            }
            const t: any = new Transpiler ({ verbose: false, go: Object.assign ({ parser: { NUM_LINES_END_FILE: 0 }, asyncMethodSuffix: 'Async', asyncSuffixExemptPaths: [ '(^|/)ts/src/abstract/' ] }, extraConfig) } as any);
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (tmp, entry)).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    const baseTypes = [
        'export type Dict = { [key: string]: any };',
        'export type List = any[];',
        'export type Str = string | undefined;',
        'export type Int = number | undefined;',
        'export type Strings = string[] | undefined;',
        'export interface Market { id?: Str; symbol?: Str; info: any; }',
    ].join ('\n') + '\n';

    const baseExchange = [
        'import { Dict, List, Str, Int, Market } from "./types.js";',
        'export class Exchange {',
        '    options: Dict = {};',
        '    exceptions: Dict = {};',
        '    accounts: List = [];',
        '    markets: Dict = {};',
        '    safeDict (o: any, k: any, d?: Dict): Dict { return o; }',
        '    safeList (o: any, k: any, d?: List): List { return o; }',
        '    safeString (o: any, k: any, d?: Str): Str { return undefined; }',
        '    safeInteger (o: any, k: any, d?: Int): Int { return undefined; }',
        '    numberToString (x: any): Str { return undefined; }',
        '    arrayConcat (a: any, b: any): List { return []; }',
        '    extend (...args: any[]): Dict { return {}; }',
        '    omit (o: any, k: any): Dict { return {}; }',
        '    handlePostOnly (m: boolean, d: boolean, params: Dict): any[] { return [ d, params ]; }',
        '    handleParamBool (params: Dict, k: string, d?: boolean): any[] { return [ d, params ]; }',
        '    handleOptionStringAndParams (params: Dict, m: string, k: string, d?: Str): any[] { return [ d, params ]; }',
        '    market (symbol: string): Market { return { info: {} }; }',
        '    safeMarket (id: any, market?: any, delim?: any, type?: any): Market { return { info: {} }; }',
        '}',
    ].join ('\n') + '\n';

    test ('positive: typed map with call/*string/*int64/slice keys and chained safeDict', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { Dict, Str } from "./base/types.js";',
            'export default class demo extends Exchange {',
            '    run (m: Dict, raw: Dict, sym: string): Dict {',
            '        const n = this.safeInteger (raw, "n");',
            '        const keys = Object.keys (m);',
            '        const a = this.safeDict (m, this.safeString (raw, "id"));',
            '        const b = this.safeDict (m, this.numberToString (n));',
            '        const c = this.safeDict (m, n);',
            '        const d = this.safeDict (this.market (sym), "precision");',
            '        const e = this.safeDict (this.safeDict (this.options, "versions", {}), "private");',
            '        const f = this.safeDict (this.accounts, 0);',
            '        let k0: Str = undefined;',
            '        for (let i = 0; i < keys.length; i++) {',
            '            const g = this.safeDict (m, keys[i]);',
            '            k0 = this.safeString (g, "x");',
            '        }',
            '        return { "a": this.safeString (a, "x"), "b": this.safeString (b, "x"), "c": this.safeString (c, "x"), "d": this.safeString (d, "x"), "e": this.safeString (e, "x"), "f": this.safeString (f, "x"), "k0": k0 };',
            '    }',
            '    caller (): Dict {',
            '        const x: Dict = {};',
            '        return this.run (x, x, "BTC/USDT");',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({ 'ts/src/base/types.ts': baseTypes, 'ts/src/base/Exchange.ts': baseExchange, 'ts/src/demo.ts': venue }, 'ts/src/demo.ts');
        expect (out).not.toContain ('SafeMapTyped(');
        expect (out).toContain ('this.Market(sym)["precision"].(map[string]any)');
        expect (out).toContain ('if 0 < len(this.Accounts)');
        expect (out).toContain ('strconv.FormatInt(*n, 10)');
        expect (out).toContain ('this.Options["versions"].(map[string]any)');
        expect (out).toContain ('m[keys[i]].(map[string]any)');
    });

    test ('positive: typed []any container with int/len-1 index and loop row typing', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { Dict, List } from "./base/types.js";',
            'export default class demo extends Exchange {',
            '    scan (raw: any): Dict {',
            '        const rows: Dict[] = this.safeList (raw, "rows", []);',
            '        const len = rows.length;',
            '        const last = this.safeDict (rows, len - 1);',
            '        const out: List = [];',
            '        for (let i = 0; i < rows.length; i++) {',
            '            const row = rows[i];',
            '            const info = this.safeDict (row, "info", {});',
            '            if (this.safeString (info, "id") !== undefined) {',
            '                out.push (row);',
            '            }',
            '        }',
            '        return { "last": last, "out": out };',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({ 'ts/src/base/types.ts': baseTypes, 'ts/src/base/Exchange.ts': baseExchange, 'ts/src/demo.ts': venue }, 'ts/src/demo.ts');
        expect (out).not.toContain ('SafeMapTyped(');
        expect (out).toContain ('idx := len - 1');
        expect (out).toContain ('row["info"].(map[string]any)');
    });

    test ('negative: untyped any parameter or untyped any key keeps SafeMapTyped', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { Dict } from "./base/types.js";',
            'export default class demo extends Exchange {',
            '    unknownContainer (p: any): Dict {',
            '        const a = this.safeDict (p, "data");',
            '        return { "a": a };',
            '    }',
            '    unknownKey (m: Dict, k: any): Dict {',
            '        const b = this.safeDict (m, k);',
            '        return { "b": b };',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({ 'ts/src/base/types.ts': baseTypes, 'ts/src/base/Exchange.ts': baseExchange, 'ts/src/demo.ts': venue }, 'ts/src/demo.ts');
        expect (out).toContain ('SafeMapTyped(p, "data")');
        expect (out).toContain ('SafeMapTyped(m, k)');
    });

    test ('positive: pre-loop concat rows, nil-init Str keys, native safeList/safeDict locals, int64 index, ternary elem', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { Dict, List, Str } from "./base/types.js";',
            'export default class demo extends Exchange {',
            '    run (raw: Dict, flag: boolean): Dict {',
            '        let rows: Dict[] = this.safeList (raw, "rows", []);',
            '        if (flag) { rows = this.arrayConcat (rows, []); }',
            '        const out: List = [];',
            '        for (let i = 0; i < rows.length; i++) {',
            '            const row = rows[i];',
            '            const flt = this.safeDict (row, "filter", {});',
            '            if ("base" in row) {',
            '                out.push (this.extend (row, { "f": this.safeString (flt, "k") }));',
            '            }',
            '        }',
            '        let marketType: Str = undefined;',
            '        if (flag) { marketType = "spot"; }',
            '        const ex = this.safeDict (this.exceptions, marketType, {});',
            '        const bids = this.safeList (raw, "bids");',
            '        let bestBidPrice: Str = undefined;',
            '        if (bids !== undefined) {',
            '            const bestBid = this.safeDict (bids, 0, {});',
            '            bestBidPrice = this.safeString (bestBid, "price");',
            '        }',
            '        const ids = Object.keys (this.markets);',
            '        const kept: List = [];',
            '        for (let i = 0; i < ids.length; i++) {',
            '            const m = this.safeDict (this.markets, ids[i]);',
            '            if (m === undefined) { continue; }',
            '            const lim = this.safeDict (m, "limits");',
            '            kept.push ({ "info": m, "l": this.safeString (lim, "min") });',
            '        }',
            '        const elems: List = this.safeList (raw, "elems", []);',
            '        const length = elems.length;',
            '        for (let i = 0; i < length; i++) {',
            '            const idx = length - 1 - i;',
            '            const el = this.safeDict (elems, idx);',
            '            out.push (this.safeString (el, "id"));',
            '        }',
            '        const first = (rows.length > 0) ? rows[0] : {};',
            '        const firstInfo = this.safeDict (first, "info", {});',
            '        return { "out": out, "ex": this.safeString (ex, "k"), "bp": bestBidPrice, "kept": kept, "fi": this.safeString (firstInfo, "k") };',
            '    }',
            '    caller (): Dict {',
            '        const x: Dict = {};',
            '        return this.run (x, true);',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({ 'ts/src/base/types.ts': baseTypes, 'ts/src/base/Exchange.ts': baseExchange, 'ts/src/demo.ts': venue }, 'ts/src/demo.ts');
        expect (out).not.toContain ('SafeMapTyped(');
        expect (out).not.toContain ('SafeListTyped(raw, "bids")');
        expect (out).not.toContain ('func() bool');
        expect (out).toContain ('var marketType *string = nil');
        expect (out).toContain ('var bids, _ = raw["bids"].([]any)');
        expect (out).toContain ('var idx int64 =');
        expect (out).toContain ('var m, _ = this.Markets[ids[i]].(map[string]any)');
    });

    test ('negative: unguarded safeDict escape keeps box for typed-nil safety', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { Dict } from "./base/types.js";',
            'export default class demo extends Exchange {',
            '    escape (k: string): Dict {',
            '        const m = this.safeDict (this.markets, k);',
            '        const lim = this.safeDict (m, "limits");',
            '        return { "info": m, "l": this.safeString (lim, "min") };',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({ 'ts/src/base/types.ts': baseTypes, 'ts/src/base/Exchange.ts': baseExchange, 'ts/src/demo.ts': venue }, 'ts/src/demo.ts');
        expect (out).toContain ('var m any = this.SafeDict(this.Markets, k)');
    });

    test ('positive: ternary-omit and copy-omit map locals rebound by handle* pair writes lower SafeMapTyped without MapTyped', () => {
        const venue = [
            'import { Exchange } from "./base/Exchange.js";',
            'import { Dict, Str } from "./base/types.js";',
            'export default class demo extends Exchange {',
            '    build (flag: boolean, params: Dict = {}): Dict {',
            '        const p2 = this.omit (params, "a");',
            '        let pOmit = flag ? this.omit (p2, "b") : p2;',
            '        let po = false;',
            '        [ po, pOmit ] = this.handlePostOnly (flag, false, pOmit);',
            '        const sl = this.safeDict (pOmit, "stopLoss");',
            '        let pBuilder = params;',
            '        let bid: Str = undefined;',
            '        if (flag) {',
            '            pBuilder = this.omit (params, "c");',
            '        } else {',
            '            [ bid, pBuilder ] = this.handleOptionStringAndParams (params, "createOrder", "bid");',
            '        }',
            '        const tp = this.safeDict (pBuilder, "takeProfit");',
            '        const pFinal = this.omit (pBuilder, "takeProfit");',
            '        return this.extend (pFinal, { "sl": this.safeString (sl, "p"), "tp": this.safeString (tp, "p"), "po": po, "bid": bid });',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpileFiles ({ 'ts/src/base/types.ts': baseTypes, 'ts/src/base/Exchange.ts': baseExchange, 'ts/src/demo.ts': venue }, 'ts/src/demo.ts');
        expect (out).not.toContain ('SafeMapTyped(');
        expect (out).toContain ('pOmit = this.OmitDict(p2, "b")');
        expect (out).toContain ('this.OmitDict(pBuilder, "takeProfit")');
        expect (out).toContain ('pOmit["stopLoss"].(map[string]any)');
        expect (out).toContain ('pBuilder["takeProfit"].(map[string]any)');
    });
});
