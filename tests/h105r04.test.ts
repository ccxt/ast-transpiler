import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('rust: H105-R04 eliminates REST into_dict call sites', () => {
    const transpileFiles = (files: Record<string, string>, targetRel: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h105r04-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            for (const [ rel, content ] of Object.entries (files)) {
                const full = path.join (root, rel);
                fs.mkdirSync (path.dirname (full), { recursive: true });
                fs.writeFileSync (full, content);
            }
            const t = new Transpiler ({ verbose: false, rust: {} });
            return t.transpileRustByPath (path.join (root, targetRel)).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    const baseExchange =
        'export type Dict = { [key: string]: any };\n' +
        'export type NullableDict = Dict | undefined;\n' +
        'export type List = any[];\n' +
        'export type Str = string | undefined;\n' +
        'export type int = number;\n' +
        'export type Bool = boolean | undefined;\n' +
        'export interface Order { id?: string; }\n' +
        'export class Exchange {\n' +
        '    fees: Dict = {};\n' +
        '    options: Dict = {};\n' +
        '    accounts: any = [];\n' +
        '    safeString (o: any, k: any, d?: any): Str { return undefined; }\n' +
        '    safeBool (o: any, k: any, d?: any): Bool { return undefined; }\n' +
        '    safeInteger (o: any, k: any, d?: any): int | undefined { return undefined; }\n' +
        '    safeValue (o: any, k: any, d?: any): any { return undefined; }\n' +
        '    safeDict (o: any, k: any, d?: any): any { return undefined; }\n' +
        '    safeList (o: any, k: any, d?: any): any[] { return []; }\n' +
        '    omit (o: any, ...k: any[]): Dict { return {}; }\n' +
        '    extend (...args: any[]): Dict { return {}; }\n' +
        '    parseJson (s: any): any { return {}; }\n' +
        '    handleParamString (p: Dict, k: string, d?: any): [Str, Dict] { return [ undefined, p ]; }\n' +
        '    handleUntilOption (k: string, r: Dict, p: Dict): [Dict, Dict] { return [ r, p ]; }\n' +
        '    async fetchRaw (p: Dict = {}): Promise<any> { return {}; }\n' +
        '    currency (code: string): Dict { return {}; }\n' +
        '    async fetchOrders (symbol?: Str, since?: int, limit?: int, params: Dict = {}): Promise<Order[]> { return []; }\n' +
        '}\n';

    test ('positive: list/map element reads, nested fees safeValue, parseJson, and Promise.all emit zero into_dict', () => {
        const abstractDemo =
            "import { Exchange, Dict } from '../base/Exchange.js';\n" +
            'export default abstract class AbstractDemo extends Exchange {\n' +
            '    privateGetA (params: Dict = {}): Promise<Dict> { return this.safeValue (params, "a"); }\n' +
            '    privateGetB (params: Dict = {}): Promise<Dict> { return this.safeValue (params, "b"); }\n' +
            '}\n';
        const venue =
            "import AbstractDemo from './abstract/demo.js';\n" +
            "import type { Dict, Str, int } from './base/Exchange.js';\n" +
            'export default class demo extends AbstractDemo {\n' +
            '    async fetchDemo (params: Dict = {}): Promise<Dict> {\n' +
            '        const rows: any[] = this.safeList (params, "rows", []);\n' +
            '        let lastCode: Str = undefined;\n' +
            '        for (let i = 0; i < rows.length; i++) {\n' +
            '            const entry = rows[i];\n' +
            '            lastCode = this.safeString (entry, "code");\n' +
            '        }\n' +
            '        const feeTiers = this.safeValue (this.safeValue (this.safeValue (this.fees, "linear"), "trading"), "tiers");\n' +
            '        const maker = this.safeString (feeTiers, "maker");\n' +
            '        const rawJson = this.safeString (params, "meta");\n' +
            '        const parsed = this.parseJson (rawJson);\n' +
            '        const dir = this.safeString (parsed, "direction");\n' +
            '        const promises = [ this.privateGetA (params), this.privateGetB (params) ];\n' +
            '        const [ resA, resB ] = await Promise.all (promises);\n' +
            '        const a = this.safeString (resA, "a");\n' +
            '        const b = this.safeString (resB, "b");\n' +
            '        return { "lastCode": lastCode, "maker": maker, "dir": dir, "a": a, "b": b };\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ 'base/Exchange.ts': baseExchange, 'abstract/demo.ts': abstractDemo, 'demo.ts': venue }, 'demo.ts');
        expect (out).not.toContain ('.into_dict()');
        expect (out).toContain ('self.fees.get("linear")');
        expect (out).toMatch (/if let Value::Dict\(__[dm]\) = self\.parseJson\(/);
        expect (out).toContain ('if let Some(Value::Dict(__m)) = resAresBVariable.get(0)');
    });

    test ('positive: omit ternary, safeDict ternary with {} defaults, and own Dict return emit zero into_dict', () => {
        const venue =
            "import { Exchange, Dict, Str } from './base/Exchange.js';\n" +
            'export default class demo extends Exchange {\n' +
            '    parseParams (params: Dict): Dict {\n' +
            '        const copied: Dict = this.extend ({}, params);\n' +
            '        const key = this.safeString (params, "k", "a");\n' +
            '        copied[key] = "1";\n' +
            '        return copied;\n' +
            '    }\n' +
            '    async cancelOne (id: string, params: Dict = {}): Promise<Dict> {\n' +
            '        const cid = this.safeString (params, "clientOrderId");\n' +
            '        const omitted = (cid !== undefined) ? this.omit (params, "clientOrderId", "client_order_id") : params;\n' +
            '        const networks: Dict = { "ETH": { "id": "1" } };\n' +
            '        const net = (cid === undefined) ? {} : this.safeDict (networks, cid, {});\n' +
            '        const netId = this.safeString (net, "id");\n' +
            '        return this.extend ({ "id": id, "netId": netId }, omitted);\n' +
            '    }\n' +
            '    async fetchList (params: Dict = {}): Promise<Dict> {\n' +
            '        const opts = this.safeDict (this.options, "fetchList", {});\n' +
            '        const src = ("types" in params) ? params : opts;\n' +
            '        const t = this.safeString (src, "types");\n' +
            '        return { "t": t };\n' +
            '    }\n' +
            '    reassignedAlias (flag: boolean, params: Dict = {}): Dict {\n' +
            '        const paramsHedged: Dict = this.omit (params, "hedged");\n' +
            '        let query = params;\n' +
            '        if (flag) {\n' +
            '            query = paramsHedged;\n' +
            '        }\n' +
            '        return { "x": this.safeString (query, "x") };\n' +
            '    }\n' +
            '    async arrayOrDict (params: Dict = {}): Promise<Dict> {\n' +
            '        const response = await this.fetchRaw (params);\n' +
            '        const data = this.safeValue (response, "data", {});\n' +
            '        const orderData = Array.isArray (data) ? this.safeDict (data, 0, {}) : this.safeDict (response, "data", {});\n' +
            '        return { "id": this.safeString (orderData, "id") };\n' +
            '    }\n' +
            '    currencyRawNested (code: string, net: Str): Dict {\n' +
            '        const currency = this.currency (code);\n' +
            '        const target = (net === undefined) ? {} : this.safeDict (this.safeDict (currency, "networks", {}), net, {});\n' +
            '        return { "fee": this.safeString (target, "fee") };\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ 'base/Exchange.ts': baseExchange, 'demo.ts': venue }, 'demo.ts');
        expect (out).not.toContain ('.into_dict()');
        expect (out).toContain ('self.omit_t(');
        expect (out).toContain ('Default::default()');
        expect (out).toContain ('(if (data.is_some()) {');
        expect (out).toContain ('});');
        expect (out).not.toContain ('&currency.raw');
    });

    test ('positive: double omit ternary keeps both locals typed crate::value::Dict', () => {
        const venue =
            "import { Exchange, Dict, Str } from './base/Exchange.js';\n" +
            'export default class demo extends Exchange {\n' +
            '    doubleOmitTernary (params: Dict = {}): Dict {\n' +
            '        const clientOrderId = this.safeString (params, "clientOrderId");\n' +
            '        const paramsOmitted = (clientOrderId !== undefined) ? this.omit (params, "clientOrderId") : params;\n' +
            '        const triggerPrice = this.safeString (paramsOmitted, "triggerPrice");\n' +
            '        const query = (triggerPrice !== undefined) ? this.omit (paramsOmitted, "triggerPrice") : paramsOmitted;\n' +
            '        return this.extend ({ "x": "1" }, query);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ 'base/Exchange.ts': baseExchange, 'demo.ts': venue }, 'demo.ts');
        expect (out).toContain ('let mut paramsOmitted: crate::value::Dict = ');
        expect (out).toContain ('let mut query: crate::value::Dict = ');
        expect (out).not.toContain ('let mut query: Value = ');
    });

    test ('negative: non-empty default safeDict and handleParamString tuple destructuring are preserved', () => {
        const venue =
            "import { Exchange, Dict, Str } from './base/Exchange.js';\n" +
            'export default class demo extends Exchange {\n' +
            '    checkPreserved (flag: boolean, params: Dict = {}): Dict {\n' +
            '        let x: Str = undefined;\n' +
            '        [ x, params ] = this.handleParamString (params, "x");\n' +
            '        const d = flag ? this.safeDict (params, "k", { "fallback": 1 }) : {};\n' +
            '        return this.extend ({ "x": x, "f": this.safeString (d, "fallback") }, params);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({ 'base/Exchange.ts': baseExchange, 'demo.ts': venue }, 'demo.ts');
        expect (out).toContain ('"fallback"');
    });
});
