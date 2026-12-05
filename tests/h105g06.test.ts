import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

describe('H105-G06 Go SafeListTyped native comma-ok lowering', () => {
    const makeTranspiler = () => {
        const t = new Transpiler({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        installCcxtGoHooks(t.goTranspiler);
        return t;
    };

    test('lowers SafeListTyped on typed map local, GetArgMap params, and as-List cast', () => {
        const input = `
type Dict = { [key: string]: any };
type List = any[];
class Exchange {
    safeDict (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }
    safeList (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }
    extend (...args: any[]): any { return {}; }
    run (params: Dict = {}) {
        const extended = this.extend ({}, params);
        const a = this.safeList (extended, 'orders');
        const b = this.safeList (params, 'clientOrderIds', []);
        const c = this.safeList (extended, 'tags') as List;
        return a.length + b.length + c.length;
    }
}
`;
        const output = squash(makeTranspiler().transpileGo(input).content);
        expect(output).toContain('var a, _ = extended["orders"].([]any)');
        expect(output).toContain('var b, _ = params["clientOrderIds"].([]any)');
        expect(output).toContain('var c, _ = extended["tags"].([]any)');
        expect(output).not.toContain('SafeListTyped(');
    });

    test('types bounded loop row and read-only map alias feeding safeList', () => {
        const input = `
type Dict = { [key: string]: any };
class Exchange {
    safeList (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }
    safeString (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }
    walk (params: Dict = {}) {
        const alias = params;
        const rows = this.safeList (alias, 'rows', []);
        let count = 0;
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const tags = this.safeList (row, 'tags', []);
            const id = this.safeString (row, 'id');
            if (id !== undefined) {
                count += tags.length;
            }
        }
        return count;
    }
}
`;
        const output = squash(makeTranspiler().transpileGo(input).content);
        expect(output).toContain('var alias map[string]any = params');
        expect(output).toContain('var rows, _ = alias["rows"].([]any)');
        expect(output).toContain('var row, _ = rows[i].(map[string]any)');
        expect(output).toContain('var tags, _ = row["tags"].([]any)');
        expect(output).not.toContain('SafeListTyped(');
    });

    test('keeps SafeListTyped for any container, variable key, integer key, and handed-out default', () => {
        const input = `
type Dict = { [key: string]: any };
class Exchange {
    safeList (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }
    keepAny (r: any) {
        const xs = this.safeList (r, 'data');
        return xs.length;
    }
    keepVarKey (params: Dict = {}, key: string = 'a') {
        const xs = this.safeList (params, key);
        return xs.length;
    }
    keepHandedOut (params: Dict = {}) {
        const xs = this.safeList (params, 'data', []);
        return xs;
    }
    keepMutatedRow (params: Dict = {}) {
        const rows = this.safeList (params, 'rows', []);
        let n = 0;
        for (let i = 0; i < rows.length; i++) {
            let row = rows[i];
            row = params;
            const tags = this.safeList (row, 'tags');
            n += tags.length;
        }
        return n;
    }
}
`;
        const output = squash(makeTranspiler().transpileGo(input).content);
        expect(output).toContain('var xs []any = SafeListTyped(r, "data")');
        expect(output).toContain('var xs []any = SafeListTyped(params, key)');
        expect(output).toContain('var xs []any xs, _ = params["data"].([]any) if xs == nil { xs = []any{} }');
        expect(output).toContain('var tags []any = SafeListTyped(row, "tags")');
    });

    test('types decoded-JSON map entry and dynamic string-key loop row feeding safeList', () => {
        const input = `
type Dict = { [key: string]: any };
class Exchange {
    safeDict (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }
    safeList (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }
    safeString (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }
    extend (...args: any[]): any { return {}; }
    readEntries (resp: Dict = {}) {
        const markets = this.safeDict (resp, 'result', {});
        const keys = Object.keys (markets);
        const out = [];
        for (let i = 0; i < keys.length; i++) {
            const id = keys[i];
            const market = markets[id];
            const fees = this.safeList (market, 'fees', []);
            out.push ({ 'count': fees.length, 'info': market });
        }
        return out;
    }
    walkDynamicKey (resp: Dict = {}) {
        const rows = this.safeList (resp, 'data', []);
        const out = [];
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const field = 'available';
            const coins = this.safeList (row, 'coin', []);
            const v = this.safeString (row, field);
            out.push (this.extend (row, { 'n': coins.length, 'v': v }));
        }
        return out;
    }
}
`;
        const output = squash(makeTranspiler().transpileGo(input).content);
        expect(output).toContain('var market, _ = markets[id].(map[string]any)');
        expect(output).toContain('var fees, _ = market["fees"].([]any)');
        expect(output).toContain('var row, _ = rows[i].(map[string]any)');
        expect(output).toContain('var coins, _ = row["coin"].([]any)');
        expect(output).not.toContain('SafeListTyped(');
    });
});
