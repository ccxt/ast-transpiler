import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as path from 'path';

const WRAPPED_PARSER = { 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' };

// A base field the C# runtime declares `List<object>` is handed to a base list parameter as it is.
describe('csharp native list field at a base list parameter', () => {
    const TMP = path.join(__dirname, 'files', 'tmp-h98r02');
    const BASE = path.join(TMP, 'ts', 'src', 'base', 'Exchange.ts');
    const A = path.join(TMP, 'ts', 'src', 'a.ts');
    let a: string;

    beforeAll(() => {
        fs.mkdirSync(path.dirname(BASE), { recursive: true });
        fs.writeFileSync(BASE,
            'export class Exchange {\n' +
            '    symbols: string[] = [];\n' +
            '    options: any = {};\n' +
            '    last: any = undefined;\n' +
            '    fetchThing (x: any): any { return x; }\n' +
            '    marketSymbols (symbols: string[]): string[] { return symbols; }\n' +
            '}\n');
        fs.writeFileSync(A,
            "import { Exchange } from './base/Exchange';\n" +
            'export class A extends Exchange {\n' +
            '    field (): string[] { return this.marketSymbols (this.symbols); }\n' +
            '    boxed (x: any): string[] { return this.marketSymbols (this.fetchThing (x)); }\n' +
            '    other (): string[] { return this.marketSymbols (this.last); }\n' +
            '    nil (): string[] { return this.marketSymbols (undefined); }\n' +
            '    local (): string[] { const held: string[] = [ "a" ]; return this.marketSymbols (held); }\n' +
            '}\n');
        const transpiler = new Transpiler({ 'verbose': false, 'csharp': { 'parser': WRAPPED_PARSER } });
        (transpiler as any).setSharedProgram([ A ]);
        a = (transpiler as any).transpileCSharpByPath(A).content;
        (transpiler as any).setSharedProgram([]);
    });

    afterAll(() => {
        fs.rmSync(TMP, { recursive: true, force: true });
    });

    test('this.symbols is passed without a conversion', () => {
        expect(a).toContain('this.marketSymbols(this.symbols)');
        expect(a).not.toContain('this.toArray(this.symbols)');
    });
    test('a boxed call result keeps the conversion', () => {
        expect(a).toContain('this.marketSymbols(this.toArray(this.fetchThing(x)))');
    });
    test('a field the runtime does not declare as a list keeps the conversion', () => {
        expect(a).toContain('this.marketSymbols(this.toArray(this.last))');
    });
    test('null stays null and a local printed as object keeps the conversion', () => {
        expect(a).toContain('this.marketSymbols(null)');
        expect(a).toContain('this.marketSymbols(this.toArray(held))');
    });
});
