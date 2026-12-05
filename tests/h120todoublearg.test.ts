import { Transpiler } from '../src/transpiler';

describe('h120: C# double? call sites pass typed double/double?, null, and literals without ToDoubleArg', () => {
    test('typed double/double? parameters, null, and literals pass natively without ToDoubleArg', () => {
        const fs = require('fs');
        const os = require('os');
        const path = require('path');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h120-'));
        const file = path.join(dir, 'ts', 'src', 'base', 'Exchange.ts');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, [
            'class Exchange {',
            '    async createOrder (symbol: string, type: string, side: string, amount: number, price: number = undefined) {', '        return symbol;', '    }',
            '    async createLimitOrder (symbol: string, side: string, amount: number, price: number) {', '        return await this.createOrder (symbol, "limit", side, amount, price);', '    }',
            '    async createMarketOrder (symbol: string, side: string, amount: number, price: number = undefined) {', '        return await this.createOrder (symbol, "market", side, amount, price);', '    }',
            '    async createFixed (symbol: string) {', '        await this.createOrder (symbol, "market", "buy", 1, undefined);', '        return await this.createOrder (symbol, "limit", "buy", 2, 3.5);', '    }',
            '}',
        ].filter((x) => typeof x === 'string').join('\n'));
        const numeric = {
            'createOrder': { 3: 'double', 4: 'double?' },
            'createLimitOrder': { 2: 'double', 3: 'double' },
            'createMarketOrder': { 2: 'double', 3: 'double?' },
        };
        const config = { 'verbose': false, 'csharp': { 'coreArgTypes': numeric, 'callSiteArgTypes': numeric, 'parser': { 'NUM_LINES_END_FILE': 0 } } };
        const output = new Transpiler(config as any).transpileCSharpByPath(file).content;
        expect(output).toContain('this.createOrder(symbol, "limit", side, amount, price);');
        expect(output).toContain('this.createOrder(symbol, "market", side, amount, price);');
        expect(output).toContain('this.createOrder(symbol, "market", "buy", 1d, null);');
        expect(output).toContain('this.createOrder(symbol, "limit", "buy", 2d, 3.5d);');
        expect(output).not.toContain('ToDoubleArg');
    });
});
