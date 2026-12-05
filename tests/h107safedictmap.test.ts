import { CCXT_GO_STRING_PTR_METHOD_NAMES, Transpiler, installCcxtGoLocalTypes, installCcxtGoFeeTierLiterals } from '../src/transpiler.js';

describe('H107 Go SafeDictMap elimination', () => {
    test('TryGetSymbolFromFutureMarkets is declared as *string helper', () => {
        expect(CCXT_GO_STRING_PTR_METHOD_NAMES).toContain('TryGetSymbolFromFutureMarkets');
        const transpiler = new Transpiler({ 'go': { 'verbose': false } });
        installCcxtGoLocalTypes(transpiler.goTranspiler);
        installCcxtGoFeeTierLiterals(transpiler.goTranspiler);
        const ts = `
class Htx {
    tryGetSymbolFromFutureMarkets (symbolOrMarketId: Str): Str {
        return symbolOrMarketId;
    }
    parseTicker (ticker: Dict, market: Market = undefined) {
        const marketId = this.safeString (ticker, 'symbol');
        const symbol = this.tryGetSymbolFromFutureMarkets (this.safeSymbol (marketId, market));
        const marketResolved = this.safeDict (this.markets, symbol, market);
        return marketResolved;
    }
}
`;
        const out = transpiler.transpileGo(ts).content;
        expect(out).toContain('var symbol *string = this.TryGetSymbolFromFutureMarkets(');
        expect(out).not.toContain('SafeDictMap(');
    });
});
