import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

jest.mock ('module', () => ({ __esModule: true, default: jest.fn () }));

describe ('rust: H105-R01 native Option<Dict> safeDict reads', () => {
    const transpile = (files: Record<string, string>, targetRel: string): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h105r01-'));
        try {
            for (const [ rel, content ] of Object.entries (files)) {
                const full = path.join (tmp, rel);
                fs.mkdirSync (path.dirname (full), { recursive: true });
                fs.writeFileSync (full, content);
            }
            const t = new Transpiler ({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } } as any);
            return t.transpileRustByPath (path.join (tmp, targetRel)).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    const base = [
        'export interface Dict { [key: string]: any }',
        'export type NullableDict = Dict | undefined;',
        'export type List = any[];',
        'export type Str = string | undefined;',
        'export type Int = number | undefined;',
        'export default class Exchange {',
        '    options: Dict = {};',
        '    tickers: Dict = {};',
        '    currencies: Dict = {};',
        '    outcomes_by_id: any = undefined;',
        '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }',
        '    safeInteger (o: any, k: any, d: Int = undefined): Int { return o; }',
        '    safeValue (o: any, k: any, d: any = undefined): any { return o; }',
        '    safeDict (o: any, k: any, d: Dict = undefined): Dict | undefined { return o; }',
        '    safeList (o: any, k: any, d: any[] = undefined): any[] { return o; }',
        '    indexBy (a: any, k: any): Dict { return {}; }',
        '    groupBy (a: any, k: any): Dict { return {}; }',
        '    handleOption (m: any, k: any, d: any = undefined): any { return d; }',
        '    parseTickers (r: any): Dict { return {}; }',
        '    sortBy (a: any, k: any): any[] { return a; }',
        '    hold (x: any): any { return x; }',
        '}',
    ].join ('\n') + '\n';

    test ('positive: REST typed List / Option<List> rows, config chain, groupBy rows, Dict locals & params lower natively', () => {
        const venue = [
            "import Exchange from './base/Exchange.js';",
            "import type { Dict, NullableDict, Str } from './base/Exchange.js';",
            'export default class venue extends Exchange {',
            '    listReads (response: Dict, flag: boolean) {',
            "        const rows = this.safeList (response, 'rows', []);",
            "        const maybe = this.safeList (response, 'maybe');",
            '        const first = this.safeDict (rows, 0);',
            '        let entry: NullableDict = undefined;',
            '        if (flag) {',
            '            entry = this.safeDict (maybe, 0);',
            '        }',
            "        return [ (first !== undefined) ? this.safeString (first, 'id') : undefined, (entry !== undefined) ? this.safeString (entry, 'id') : undefined ];",
            '    }',
            '    configChain (accountIdx: Str, keyIdx: Str) {',
            "        const cached = this.safeDict (this.safeDict (this.safeDict (this.safeDict (this.options, 'auths', {}), accountIdx, {}), keyIdx, {}), 'signer');",
            '        return cached !== undefined;',
            '    }',
            '    groupRows (data: any[]) {',
            "        const grouped = this.groupBy (data, 'ccy');",
            '        const keys = Object.keys (grouped);',
            '        for (let i = 0; i < keys.length; i++) {',
            '            const key = keys[i];',
            '            const chains = grouped[key];',
            '            for (let j = 0; j < chains.length; j++) {',
            '                const chain = this.safeDict (chains, j);',
            "                if (chain !== undefined) { this.hold (this.safeString (chain, 'id')); }",
            '            }',
            '        }',
            '    }',
            '    parseTiers (info: any) {',
            '        for (let i = 0; i < info.length; i++) {',
            '            const tier = this.safeDict (info, i);',
            "            if (tier !== undefined) { this.hold (this.safeString (tier, 'tier')); }",
            '        }',
            '    }',
            '    dictLookups (rowsByHash: Dict, response: Dict, symbol: string) {',
            "        const opt = this.handleOption ('fetchOHLCV', 'timeframes');",
            '        let tf: NullableDict = undefined;',
            "        const mType = this.safeString (response, 'type');",
            '        tf = this.safeDict (opt, mType);',
            '        const raw = this.safeDict (rowsByHash, symbol);',
            "        return [ (tf !== undefined) ? this.safeString (tf, '1m') : undefined, (raw !== undefined) ? this.safeString (raw, 'id') : undefined ];",
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpile ({ 'ts/src/base/Exchange.ts': base, 'ts/src/venue.ts': venue }, 'ts/src/venue.ts');
        expect (out).toContain ('rows.get(0).and_then(Value::as_dict)');
        expect (out).toContain ('(if let Some(__l) = &maybe { __l.get(0).and_then(Value::as_dict) } else { None })');
        expect (out).toContain ('self.options.get("auths").unwrap_or(&crate::value::NULL).at(accountIdx.as_str().unwrap_or("null")).at(keyIdx.as_str().unwrap_or("null")).at("signer").as_dict()');
        expect (out).toContain ('chains.as_array().map(Vec::as_slice).unwrap_or_default().get(j as usize).and_then(Value::as_dict)');
        expect (out).toContain ('info.as_array().map(Vec::as_slice).unwrap_or_default().get(i as usize).and_then(Value::as_dict)');
        expect (out).toContain ('(if let Some(__d) = opt.as_map() { __d.get(mType.as_deref().unwrap_or("null")).and_then(Value::as_dict) } else { None })');
        expect (out).toContain ('(if let Some(__d) = rowsByHash.as_map() { __d.get(symbol.as_str().unwrap_or_default()).and_then(Value::as_dict) } else { None })');
        expect (out).not.toContain ('safe_dict_o(');
        expect (out).not.toContain ('.into_opt_dict()');
    });

    test ('positive: pro Dict locals (int key, str-array key, self.tickers) & prediction outcomes_by_id lower natively', () => {
        const pro = [
            "import Exchange from '../base/Exchange.js';",
            "import type { Dict, Str } from '../base/Exchange.js';",
            'export default class pvenue extends Exchange {',
            '    handleSub (client: any, message: Dict) {',
            "        const subsById = this.indexBy (client.subscriptions, 'id');",
            "        const id = this.safeInteger (message, 'i');",
            '        const sub = this.safeDict (subsById, id);',
            '        if (sub !== undefined) {',
            "            this.hold (this.safeString (sub, 'm'));",
            '        }',
            "        const update = this.safeDict (message, 'update', {});",
            "        const balanceKeys = [ 'locked', 'unlocked' ];",
            '        for (let i = 0; i < balanceKeys.length; i++) {',
            '            const nb = this.safeDict (update, balanceKeys[i]);',
            "            if (nb !== undefined) { this.hold (this.safeString (nb, 'a')); }",
            '        }',
            "        const sym: string = this.safeString (message, 's', '');",
            '        const prev = this.safeDict (this.tickers, sym);',
            '        if (prev !== undefined) {',
            "            this.hold (this.safeString (prev, 'p'));",
            '        }',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const pred = [
            "import Exchange from '../base/Exchange.js';",
            "import type { Str } from '../base/Exchange.js';",
            'export default class pmarket extends Exchange {',
            '    tokenToSym (tokenId: Str): Str {',
            '        const obj = this.safeDict (this.outcomes_by_id, tokenId);',
            "        return (obj !== undefined) ? this.safeString (obj, 'outcome') : undefined;",
            '    }',
            '}',
        ].join ('\n') + '\n';
        const proOut = transpile ({ 'ts/src/base/Exchange.ts': base, 'ts/src/pro/pvenue.ts': pro }, 'ts/src/pro/pvenue.ts');
        expect (proOut).toContain ('(if let Some(__n) = id { subsById.get(&__n.to_string()).and_then(Value::as_dict) } else { None })');
        expect (proOut).toContain ('(if let Some(__k) = balanceKeys.get(i as usize).and_then(Value::as_str) { update.get(__k).and_then(Value::as_dict) } else { None })');
        expect (proOut).toContain ('self.tickers.get(sym.as_str()).and_then(Value::as_dict)');
        expect (proOut).not.toContain ('.into_opt_dict()');
        const predOut = transpile ({ 'ts/src/base/Exchange.ts': base, 'ts/src/prediction/pmarket.ts': pred }, 'ts/src/prediction/pmarket.ts');
        expect (predOut).toContain ('(if let Some(__d) = self.outcomes_by_id.as_map() { __d.get(tokenId.as_str().unwrap_or("null")).and_then(Value::as_dict) } else { None })');
        expect (predOut).not.toContain ('.into_opt_dict()');
    });

    test ('negative: untyped any param, pro marker dict, and defaulted safeDict do not fire', () => {
        const venue = [
            "import Exchange from './base/Exchange.js';",
            "import type { Dict, Str } from './base/Exchange.js';",
            'export default class neg extends Exchange {',
            '    unknownAny (raw: any, k: Str) {',
            '        const d = this.safeDict (raw, k);',
            "        return (d !== undefined) ? this.safeString (d, 'a') : undefined;",
            '    }',
            '    withDefault (rows: Dict[]) {',
            '        const d = this.safeDict (rows, 0, { "a": 1 });',
            "        return (d !== undefined) ? this.safeString (d, 'a') : undefined;",
            '    }',
            '}',
        ].join ('\n') + '\n';
        const out = transpile ({ 'ts/src/base/Exchange.ts': base, 'ts/src/neg.ts': venue }, 'ts/src/neg.ts');
        expect (out).not.toContain ('.and_then(Value::as_dict)');
        const proNeg = [
            "import Exchange from '../base/Exchange.js';",
            "import type { Dict, Str } from '../base/Exchange.js';",
            'export default class pneg extends Exchange {',
            '    markerSub (client: any, k: Str) {',
            "        const subs = this.safeDict (client.subscriptions, 'orders', {});",
            '        const row = this.safeDict (subs, k);',
            "        return (row !== undefined) ? this.safeString (row, 'a') : undefined;",
            '    }',
            '}',
        ].join ('\n') + '\n';
        const proOut = transpile ({ 'ts/src/base/Exchange.ts': base, 'ts/src/pro/pneg.ts': proNeg }, 'ts/src/pro/pneg.ts');
        expect (proOut).not.toContain ('.and_then(Value::as_dict)');
    });
});
