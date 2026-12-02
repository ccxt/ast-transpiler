import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

describe('H105-R06: keyed safeDict native lowering', () => {
    const base =
        'export interface Dict { [key: string]: any }\n' +
        'export type Str = string | undefined;\n' +
        'export type Int = number | undefined;\n' +
        'export interface CurrencyInterface { id?: string; code?: string; networks?: Dict; }\n' +
        'export default class Exchange {\n' +
        '    currency (code: string): CurrencyInterface { return {}; }\n' +
        '    options: Dict = {};\n' +
        '    markets: Dict = {};\n' +
        '    markets_by_id: Dict = {};\n' +
        '    currencies: Dict = {};\n' +
        '    exceptions: Dict = {};\n' +
        '    safeDict (o: any, k: any, d: Dict = undefined): Dict | undefined { return o[k]; }\n' +
        '    safeList (o: any, k: any, d: any[] = undefined): any[] | undefined { return o[k]; }\n' +
        '    safeString (o: any, k: any, d: Str = undefined): Str { return o[k]; }\n' +
        '    safeInteger (o: any, k: any, d: Int = undefined): Int { return o[k]; }\n' +
        '    numberToString (x: any): Str { return String (x); }\n' +
        '    hold (x: any): any { return x; }\n' +
        '}\n';
    const run = (body: string, file = 'ts/src/venue.ts') => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h105-r06-'));
        fs.mkdirSync(path.join(root, 'ts/src/base'), { recursive: true });
        fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
        fs.writeFileSync(path.join(root, 'ts/src/base/Exchange.ts'), base);
        const up = file.split('/').length - 3;
        fs.writeFileSync(path.join(root, file), "import Exchange from '" + '../'.repeat(up) + "./base/Exchange.js';\nimport type { Dict, Str, Int } from '" + '../'.repeat(up) + "./base/Exchange.js';\nexport default class venue extends Exchange {\n" + body + '}\n');
        const t = new Transpiler({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        try {
            return t.transpileRustByPath(path.join(root, file)).content;
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };

    test('single-property object literal wrapper unwraps without safeDict', () => {
        const out = run(
            '    m (response: any) {\n' +
            "        const balances = this.safeDict ({ 'balances': response }, 'balances', {});\n" +
            "        return this.safeString (balances, 'timestamp');\n" +
            '    }\n');
        expect(out).toContain('(if let Value::Dict(__m) = &response { std::sync::Arc::clone(__m) } else { Default::default() })');
        expect(out).not.toContain('self.safeDict(');
    });

    test('self.markets / self.currencies / self.exceptions read natively without .clone()', () => {
        const out = run(
            '    m (symbol: Str, marketType: Str) {\n' +
            '        const mk = this.safeDict (this.markets, symbol, {});\n' +
            '        const cur = this.safeDict (this.currencies, symbol, {});\n' +
            '        const ex = this.safeDict (this.exceptions, marketType, {});\n' +
            "        return this.hold ([ this.safeString (mk, 'id'), this.safeString (cur, 'code'), this.safeString (ex, 'err') ]);\n" +
            '    }\n');
        expect(out).toContain('if let Some(__d) = &self.markets { if let Some(Value::Dict(__m)) = __d.get(symbol.to_string().as_str())');
        expect(out).toContain('if let Some(Value::Dict(__m)) = self.currencies.get(symbol.to_string().as_str())');
        expect(out).toContain('if let Value::Dict(__d) = &self.exceptions { if let Some(Value::Dict(__m)) = __d.get(marketType.to_string().as_str())');
        expect(out).not.toContain('self.exceptions.clone()');
    });

    test('nested 3-level safeDict chains lower natively under 400 chars', () => {
        const out = run(
            '    m (accountIndex: string, apiKeyIndex: string) {\n' +
            "        const cached = this.safeDict (this.safeDict (this.safeDict (this.options, 'auths', {}), accountIndex, {}), apiKeyIndex, {});\n" +
            "        return this.safeString (cached, 'signer');\n" +
            '    }\n');
        expect(out).toContain('self.options.get("auths")');
        expect(out).toContain('__p1.get(accountIndex.to_string().as_str())');
        expect(out).toContain('__p2.get(apiKeyIndex.to_string().as_str())');
        for (const line of out.split('\n')) {
            expect(line.length).toBeLessThanOrEqual(400);
        }
    });

    test('Option<i64> key on Dict local lowers compactly without long400', () => {
        const out = run(
            '    m (currency: Dict) {\n' +
            "        const statusesResponse = this.safeDict (this.options, '_temp', {});\n" +
            "        const numericId = this.safeInteger (currency, 'id');\n" +
            '        const statuses = this.safeDict (statusesResponse, numericId, {});\n' +
            "        return this.safeString (statuses, 'deposit');\n" +
            '    }\n');
        expect(out).toContain('statusesResponse.get((if let Some(__k) = numericId { __k.to_string() } else { "null".to_string() }).as_str())');
        for (const line of out.split('\n')) {
            expect(line.length).toBeLessThanOrEqual(400);
        }
    });

    test('List local with i64 and Option<i64> keys reads natively', () => {
        const out = run(
            '    m (response: any, market: Dict) {\n' +
            "        const elements = this.safeList (response, 'elements', []);\n" +
            '        const total = elements.length;\n' +
            '        const lastIdx = total - 1;\n' +
            '        const last = this.safeDict (elements, lastIdx, {});\n' +
            "        const optIdx = this.safeInteger (market, 'index');\n" +
            '        const extra = this.safeDict (elements, optIdx, {});\n' +
            "        return this.hold ([ this.safeString (last, 'a'), this.safeString (extra, 'b') ]);\n" +
            '    }\n');
        expect(out).toContain('elements.get(lastIdx as usize)');
        expect(out).toContain('if let Some(__i) = optIdx { if let Some(Value::Dict(__m)) = elements.get(__i as usize)');
    });

    test('currency struct element-access receiver parenthesises &(currency).raw', () => {
        const out = run(
            '    m (code: string, networkCode: Str) {\n' +
            '        const currency = this.currency (code);\n' +
            "        const targetNetwork = this.safeDict (currency['networks'], networkCode, {});\n" +
            "        return this.safeString (targetNetwork, 'fee');\n" +
            '    }\n');
        expect(out).toContain('if let Value::Dict(__p0) = &(currency).raw { if let Some(Value::Dict(__p1)) = __p0.get("networks")');
        expect(out).not.toContain('&currency.raw');
    });

    test('string literal key on direct receiver stays safeDict for safe_dict_k_t', () => {
        const out = run(
            '    m (response: any) {\n' +
            "        const data = this.safeDict (response, 'data', {});\n" +
            "        return this.safeString (data, 'id');\n" +
            '    }\n');
        expect(out).toContain('self.safeDict(');
    });
});
