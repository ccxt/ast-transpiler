import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

describe('H131-R04: native ScalarArg precision value slot eliminates Value boxing', () => {
    const run = (venueBody: string, enableFlag = true) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astfx-h131r04-'));
        fs.mkdirSync(path.join(root, 'ts/src/base'), { recursive: true });
        fs.writeFileSync(path.join(root, 'ts/src/base/Exchange.ts'),
            'export type Str = string | undefined;\n'
            + 'export interface Dict { [key: string]: any }\n'
            + 'export default class Exchange {\n'
            + '    precisionMode: any = 0;\n'
            + '    paddingMode: any = 0;\n'
            + '    market (symbol: Str): Dict { return {}; }\n'
            + '    decimalToPrecision (x: any, r: any, p: any, c: any = undefined, pad: any = undefined): string { return String (x); }\n'
            + '    numberToString (x: any): Str { return String (x); }\n'
            + '    hold (x: any): any { return x; }\n'
            + '    // METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT\n'
            + '    costToPrecision (symbol: Str, cost: any): Str {\n'
            + '        if (cost === undefined) {\n'
            + '            return undefined;\n'
            + '        }\n'
            + '        return this.decimalToPrecision (cost, 1, 8, this.precisionMode, this.paddingMode);\n'
            + '    }\n'
            + '    amountToPrecision (symbol: Str, amount: any): Str {\n'
            + '        if (amount === undefined) {\n'
            + '            return undefined;\n'
            + '        }\n'
            + '        return this.decimalToPrecision (amount, 1, 8, this.precisionMode, this.paddingMode);\n'
            + '    }\n'
            + '    priceToPrecision (symbol: Str, price: any): Str {\n'
            + '        if (price === undefined) {\n'
            + '            return undefined;\n'
            + '        }\n'
            + '        return this.decimalToPrecision (price, 0, 8, this.precisionMode, this.paddingMode);\n'
            + '    }\n'
            + '}\n');
        fs.writeFileSync(path.join(root, 'ts/src/venue.ts'),
            "import Exchange from './base/Exchange.js';\nimport type { Str } from './base/Exchange.js';\nexport default class venue extends Exchange {\n" + venueBody + '}\n');
        const t = new Transpiler({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        if (enableFlag) {
            (t.rustTranspiler as any).rustScalarPrecisionSlot = true;
        }
        try {
            return {
                base: t.transpileRustByPath(path.join(root, 'ts/src/base/Exchange.ts')).content,
                venue: t.transpileRustByPath(path.join(root, 'ts/src/venue.ts')).content,
            };
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };

    test('base cost/amount/priceToPrecision emit ScalarArg directly without Value boxing or to_value', () => {
        const { base } = run('');
        expect(base).toContain('pub fn costToPrecision(&self, symbol: Option<&str>, cost: impl crate::value::ScalarArg) -> Option<String>');
        expect(base).toContain('pub fn amountToPrecision(&self, symbol: Option<&str>, amount: impl crate::value::ScalarArg) -> Option<String>');
        expect(base).toContain('pub fn priceToPrecision(&self, symbol: Option<&str>, price: impl crate::value::ScalarArg) -> Option<String>');
        expect(base).toContain('if (matches!(crate::value::ScalarArg::scalar(&cost), crate::value::ScalarRef::Null))');
        expect(base).toContain('if (matches!(crate::value::ScalarArg::scalar(&amount), crate::value::ScalarRef::Null))');
        expect(base).toContain('if (matches!(crate::value::ScalarArg::scalar(&price), crate::value::ScalarRef::Null))');
        expect(base).toContain('self.decimalToPrecision(&cost,');
        expect(base).toContain('self.decimalToPrecision(&amount,');
        expect(base).toContain('self.decimalToPrecision(&price,');
        expect(base).not.toContain('let mut cost: Value');
        expect(base).not.toContain('let mut amount: Value');
        expect(base).not.toContain('let mut price: Value');
        expect(base).not.toContain('to_value');
    });

    test('venue overrides calling decimalToPrecision and numberToString lend &param with zero clones', () => {
        const { venue } = run(
            '    override amountToPrecision (symbol: Str, amount: any): string {\n'
            + '        const result = this.decimalToPrecision (amount, 0, 8, this.precisionMode, this.paddingMode);\n'
            + '        const s = this.numberToString (amount);\n'
            + '        if (s === undefined) {\n'
            + '            return result;\n'
            + '        }\n'
            + '        return result;\n'
            + '    }\n'
            + '    override costToPrecision (symbol: Str, cost: any): Str {\n'
            + '        const s = this.numberToString (cost);\n'
            + '        return s;\n'
            + '    }\n'
        );
        expect(venue).toContain('pub fn amountToPrecision(&self, symbol: Option<&str>, amount: impl crate::value::ScalarArg) -> Option<String>');
        expect(venue).toContain('self.decimalToPrecision(&amount,');
        expect(venue).toContain('self.numberToString(&amount)');
        expect(venue).not.toContain('amount.clone()');
        expect(venue).not.toContain('let mut amount: Value');
        expect(venue).toContain('pub fn costToPrecision(&self, symbol: Option<&str>, cost: impl crate::value::ScalarArg) -> Option<String>');
        expect(venue).toContain('self.numberToString(&cost)');
        expect(venue).not.toContain('let mut cost: Value');
    });

    test('negative: venue override passing precision param to non-scalar sink or mutating it keeps impl Into<crate::Value>', () => {
        const { venue } = run(
            '    override amountToPrecision (symbol: Str, amount: any): Str {\n'
            + '        return this.hold (amount);\n'
            + '    }\n'
            + '    override costToPrecision (symbol: Str, cost: any): Str {\n'
            + '        cost = 0;\n'
            + '        return this.decimalToPrecision (cost, 1, 8);\n'
            + '    }\n'
        );
        expect(venue).toContain('pub fn amountToPrecision(&self, symbol: Option<&str>, amount: impl Into<crate::Value>) -> Option<String>');
        expect(venue).toContain('let mut amount: Value = amount.into();');
        expect(venue).toContain('pub fn costToPrecision(&self, symbol: Option<&str>, cost: impl Into<crate::Value>) -> Option<String>');
        expect(venue).toContain('let mut cost: Value = cost.into();');
    });
});
