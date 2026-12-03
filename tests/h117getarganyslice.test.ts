import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

const STUB_TYPES = `
    type Dict = { [key: string]: any };
    type Str = string | undefined;
    type Market = Dict;
    class Exchange {
        market (symbol: string): Market { return {}; }
        extend (...args: any[]): Dict { return {}; }
        safeDict (d: any, k: any, def?: any): any { return undefined; }
    }
`;

function transpileWs (name: string, body: string): string {
    const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h117-'));
    const proDir = path.join (dir, 'ts', 'src', 'pro');
    fs.mkdirSync (proDir, { recursive: true });
    const file = path.join (proDir, `${name}.ts`);
    const src = `${STUB_TYPES}
export default class ${name} extends Exchange {
${body}
}
`;
    fs.writeFileSync (file, src);
    try {
        const t = new Transpiler ({ go: { includeImports: false } });
        t.goTranspiler.CCXT_GO_BASE_DICT_METHODS = [ 'safeDict' ];
        t.goTranspiler.CCXT_GO_TYPED_PARAMS_TREE = path.join (dir, 'ts', 'src');
        return t.transpileGoByPath (file).content;
    } finally {
        fs.rmSync (dir, { recursive: true, force: true });
    }
}

describe ('H117: Go GetArgAnySlice removal', () => {
    test ('required nullable lockstep Dict[] | undefined param types as []any across nil and slice callers without GetArgAnySlice', () => {
        const out = transpileWs ('nado', `
    async watchTrades (symbols: string[], params: Dict = {}) {
        const markets: Market[] = [];
        const messageHashes: string[] = [];
        for (let i = 0; i < symbols.length; i++) {
            markets.push (this.market (symbols[i]));
            messageHashes.push ('t:' + symbols[i]);
        }
        return await this.watchPublicMultiple ('trade', markets, messageHashes, undefined, params);
    }
    async watchCandles (symbols: string[], params: Dict = {}) {
        const markets: Market[] = [];
        const messageHashes: string[] = [];
        const subscriptionParams: Dict[] = [];
        for (let i = 0; i < symbols.length; i++) {
            markets.push (this.market (symbols[i]));
            messageHashes.push ('c:' + symbols[i]);
            subscriptionParams.push (this.extend (params, {}));
        }
        return await this.watchPublicMultiple ('candle', markets, messageHashes, subscriptionParams, params);
    }
    async watchPublicMultiple (streamType: string, markets: Market[], messageHashes: string[], subscriptionParams: Dict[] | undefined, params: Dict = {}) {
        for (let i = 0; i < messageHashes.length; i++) {
            const m = markets[i];
            const rp = (subscriptionParams === undefined) ? params : subscriptionParams[i];
            this.safeDict (m, 'id');
            this.safeDict (rp, 'id');
        }
    }
`);
        expect (out).toContain ('subscriptionParams []any, optionalArgs ...any');
        expect (out).toContain ('var params map[string]any = GetArgMap(optionalArgs, 0, map[string]any{})');
        expect (out).toContain ('rp = subscriptionParams[i]');
        expect (out).not.toContain ('GetArgAnySlice');
        expect (out).not.toContain ('GetValue(subscriptionParams');
    });

    test ('optional []any parameter never emits GetArgAnySlice', () => {
        const out = transpileWs ('opt', `
    helper (items: Dict[] | undefined = undefined) {
        return items;
    }
`);
        expect (out).not.toContain ('GetArgAnySlice');
    });
});
