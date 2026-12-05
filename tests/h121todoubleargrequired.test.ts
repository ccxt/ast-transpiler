import { Transpiler } from '../src/transpiler';

describe('h121: C# double parameters negate natively without shadow or ToDoubleArgRequired', () => {
    test('negated double parameter passes (-amount) bare to double callee with no amountVar shadow', () => {
        const fs = require('fs');
        const os = require('os');
        const path = require('path');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h121-'));
        const file = path.join(dir, 'ts', 'src', 'mudrex.ts');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, [
            'class mudrex {',
            '    async addMargin (symbol: string, amount: number, params = {}) {', '        return symbol;', '    }',
            '    async reduceMargin (symbol: string, amount: number, params = {}) {', '        return await this.addMargin (symbol, -amount, params);', '    }',
            '}',
        ].join('\n'));
        const numeric = { 'addMargin': { 1: 'double' }, 'reduceMargin': { 1: 'double' } };
        const config = { 'verbose': false, 'csharp': { 'coreArgTypes': numeric, 'callSiteArgTypes': numeric, 'parser': { 'NUM_LINES_END_FILE': 0 } } };
        const output = new Transpiler(config as any).transpileCSharpByPath(file).content;
        expect(output).toContain('reduceMargin(object symbol, double amount, object parameters = null)');
        expect(output).not.toContain('amountVar');
        expect(output).toContain('return await this.addMargin(symbol, (-amount), parameters);');
        expect(output).not.toContain('ToDoubleArgRequired');
    });
});
