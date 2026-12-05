import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

describe('Go test helper native typing (DateNow, AppendToArray, ToUpper, GetLength, Replace, Divide, Multiply, Float64Arg)', () => {
    function makeTranspiler() {
        const t = new Transpiler({ verbose: false, go: { useTypeScriptChecker: true } });
        installCcxtGoLocalTypes(t.goTranspiler, undefined, { isRoundNumber: [ 0 ] });
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoParamTypes(t.goTranspiler);
        return t;
    }

    test('Date.now() emits time.Now().UnixMilli() with time import in test files', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h131g07-'));
        try {
            const file = path.join(dir, 'ts', 'src', 'pro', 'test', 'Exchange', 'test.watchLiquidations.ts');
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, `
function testWatchLiquidations () {
    let now = Date.now ();
    const ends = now + 10000;
    while (now < ends) {
        now = Date.now ();
    }
}
`);
            const t = makeTranspiler();
            const out = t.transpileGoByPath(file).content;
            expect(out).toContain('import "time"');
            expect(out).toContain('var now int64 = time.Now().UnixMilli()');
            expect(out).toContain('var ends int64 = now + 10000');
            expect(out).toContain('for now < ends');
            expect(out).toContain('now = time.Now().UnixMilli()');
            expect(out).not.toContain('DateNow');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('testMainClass typing removes AppendToArray, GetLength, ToUpper, Replace, Divide, Multiply', () => {
        const ts = `
type Dict = { [key: string]: any };
type Str = string | undefined;
type Num = number | undefined;
function ioDirRead (p: string): string[] { return []; }
class Exchange {
    id: string = '';
    safeString (o: any, k: string, d?: any): Str { return undefined; }
    safeNumber (o: any, k: string, d?: any): Num { return undefined; }
    inArray (a: any, b: any): boolean { return false; }
}
class testMainClass {
    onlySpecificTests: string[] = [];
    check () {
        const testFileName = 'fetchTicker';
        this.onlySpecificTests.push (testFileName);
        if (this.onlySpecificTests.length > 0) {
            return true;
        }
        return false;
    }
    addPadding (message: string, size: any) {
        const messageLength = message.length;
        const missingSpace = size - messageLength - 0;
        return missingSpace;
    }
    loadCreds (exchange: Exchange, reqCreds: Dict) {
        const exchangeId = exchange.id;
        const objkeys = Object.keys (reqCreds);
        for (let i = 0; i < objkeys.length; i++) {
            const credential = objkeys[i];
            const fullKey = exchangeId + '_' + credential;
            const credentialEnvName = fullKey.toUpperCase ();
            return credentialEnvName;
        }
        return '';
    }
    loadStatic (dir: string) {
        const files = ioDirRead (dir);
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const exchangeName = file.replace ('.json', '');
            return exchangeName;
        }
        return '';
    }
    checkMargin (exchange: Exchange, position: Dict, isInverse: boolean, isLong: boolean) {
        const entryPrice = exchange.safeNumber (position, 'entryPrice');
        const liquidationPrice = exchange.safeNumber (position, 'liquidationPrice');
        const contracts = exchange.safeNumber (position, 'contracts');
        const contractSize = exchange.safeNumber (position, 'contractSize');
        const collateral = exchange.safeNumber (position, 'collateral');
        if ((entryPrice !== undefined) && (liquidationPrice !== undefined) && (contracts !== undefined) && (contractSize !== undefined) && (collateral !== undefined)) {
            if ((entryPrice > 0) && (liquidationPrice > 0) && (contracts > 0) && (contractSize > 0) && (collateral > 0)) {
                let priceDiff = 0;
                if (isInverse) {
                    const invEntry = 1 / entryPrice;
                    const invLiq = 1 / liquidationPrice;
                    priceDiff = (invEntry > invLiq) ? (invEntry - invLiq) : (invLiq - invEntry);
                } else {
                    priceDiff = (entryPrice > liquidationPrice) ? (entryPrice - liquidationPrice) : (liquidationPrice - entryPrice);
                }
                const lossFromEntry = priceDiff * contracts * contractSize;
                const maxTolerance = collateral * 0.05;
                return lossFromEntry + maxTolerance;
            }
        }
        return 0;
    }
    getTestSymbol (exchange: Exchange, isSpot: boolean, symbols: any) {
        let symbol: Str = undefined;
        for (let i = 0; i < symbols.length; i++) {
            const s = symbols[i];
            symbol = s;
            break;
        }
        return symbol;
    }
    getValidSymbol (exchange: Exchange, activeMarkets: any[]) {
        const activeSymbols: string[] = [];
        for (let i = 0; i < activeMarkets.length; i++) {
            const activeSymbol = exchange.safeString (activeMarkets[i], 'symbol');
            if (activeSymbol !== undefined) {
                activeSymbols.push (activeSymbol);
            }
        }
        let symbol = this.getTestSymbol (exchange, true, activeSymbols);
        if (symbol === undefined) {
            symbol = exchange.safeString (activeMarkets[0], 'symbol');
        }
        return symbol;
    }
    useSymbol (exchange: Exchange, activeMarkets: any[]) {
        let spotSymbols: any = undefined;
        const primarySymbol = this.getValidSymbol (exchange, activeMarkets);
        if (primarySymbol !== undefined) {
            const secondarySymbol = primarySymbol.replace ('BTC', 'ETH');
            spotSymbols = [ primarySymbol, secondarySymbol ];
        }
        return spotSymbols;
    }
}
`;
        const t = makeTranspiler();
        const out = t.transpileGo(ts).content;
        expect(out).toContain('OnlySpecificTests []string `default:"[]string{}"`');
        expect(out).toContain('this.OnlySpecificTests = append(this.OnlySpecificTests, testFileName)');
        expect(out).toContain('len(this.OnlySpecificTests)');
        expect(out).toContain('var messageLength int = len(message)');
        expect(out).toContain('strings.ToUpper(fullKey)');
        expect(out).toContain('strings.Replace(file, ".json", "", 1)');
        expect(out).toContain('var invEntry float64 = 1 / *entryPrice');
        expect(out).toContain('var invLiq float64 = 1 / *liquidationPrice');
        expect(out).toContain('var priceDiff float64 = 0');
        expect(out).toContain('var lossFromEntry float64 = (priceDiff**contracts) * *contractSize');
        expect(out).toContain('activeSymbols = append(activeSymbols, *activeSymbol)');
        expect(out).toContain('strings.Replace(*primarySymbol, "BTC", "ETH", 1)');
        expect(out).toContain('[]any{*primarySymbol, secondarySymbol}');
        expect(out).not.toContain('AppendToArray(');
        expect(out).not.toContain('GetLength(');
        expect(out).not.toMatch(/(?<![.\w])ToUpper\(/);
        expect(out).not.toMatch(/(?<![.\w])Replace\(/);
        expect(out).not.toContain('Divide(');
        expect(out).not.toContain('Multiply(');
    });

    test('negative: unguarded divisor and unguarded pointer do not emit unsafe native division', () => {
        const ts = `
type Dict = { [key: string]: any };
type Num = number | undefined;
class Exchange {
    safeNumber (o: any, k: string): Num { return undefined; }
}
class testMainClass {
    unsafeDiv (exchange: Exchange, pos: Dict) {
        const entryPrice = exchange.safeNumber (pos, 'entryPrice');
        if (entryPrice !== undefined) {
            const inv = 1 / entryPrice;
            return inv;
        }
        return 0;
    }
}
`;
        const t = makeTranspiler();
        const out = t.transpileGo(ts).content;
        expect(out).toContain('Divide(1, entryPrice)');
    });

    test('exchange test arithmetic emits native division/multiplication without Divide, Multiply, Float64Arg', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h131g07-'));
        try {
            const file = path.join(dir, 'ts', 'src', 'test', 'Exchange', 'test.fetchOHLCV.ts');
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, `
type Num = number | undefined;
class Exchange {
    parseTimeframe (tf: string): number { return 60; }
    safeInteger (o: any, k: any): Num { return undefined; }
    isRoundNumber (v: number): boolean { return true; }
}
function testFetchOHLCV (exchange: Exchange, ohlcvs: any[]) {
    const limits = [ undefined, 5 ];
    for (let i = 0; i < limits.length; i++) {
        const limit = limits[i];
        helperCheck (exchange, limit, ohlcvs);
    }
}
function helperCheck (exchange: Exchange, limit: Num, ohlcvs: any[]) {
    const durationMs = exchange.parseTimeframe ('1m') * 1000;
    if (limit !== undefined) {
        const maxExpected = limit * durationMs;
    }
    const a = exchange.safeInteger (ohlcvs, 0);
    const b = exchange.safeInteger (ohlcvs, 1);
    if ((a !== undefined) && (b !== undefined)) {
        const diff = a - b;
        const isRound = exchange.isRoundNumber (diff / durationMs);
        return isRound;
    }
    return false;
}
`);
            const t = makeTranspiler();
            const out = t.transpileGoByPath(file).content;
            expect(out).toContain('var isRound bool = exchange.IsRoundNumber(float64(diff) / float64(durationMs))');
            expect(out).not.toContain('Float64Arg(');
            expect(out).not.toContain('Divide(');
            expect(out).not.toContain('Multiply(');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
