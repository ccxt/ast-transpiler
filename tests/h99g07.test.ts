import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// `S[k]` handed to a safe reader inside `if (k in S)`, S a map slot: the read goes through the map view the test bound
describe('h99g07: a keyed read of a slot inside its own membership test', () => {
    const HEAD = 'type Dict = {[key: string]: any};\nexport default class Exchange {\n'
        + '    safeString (a, b, c?): string | undefined { return undefined; }\n'
        + '    other (a): any { return a; }\n'
        + '    m (fees: any[], rate: string | undefined, anyKey: any) {\n'
        + '        const reduced: Dict = {};\n'
        + '        for (let i = 0; i < fees.length; i++) {\n'
        + '            const code: string = i.toString ();\n'
        + '            const code2: string = i.toString ();\n'
        + '            if (!(code in reduced)) {\n                reduced[code] = {};\n            }\n'
        + '            const rate2 = this.safeString (fees[i], \'rate\');\n'
        + '            const rateKey: string = (rate2 === undefined) ? \'\' : rate2;\n';
    const TAIL = '        }\n        return reduced;\n    }\n}\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'h99g07-'));
        try {
            const src = path.join(tmp, 'ts', 'src', 'base');
            fs.mkdirSync(src, { 'recursive': true });
            const file = path.join(src, 'Exchange.ts');
            fs.writeFileSync(file, HEAD + body + TAIL);
            const t: any = new Transpiler({ 'verbose': false, 'go': {} });
            installCcxtGoHooks(t.goTranspiler);
            return t.transpileGoByPath(file).content;
        } finally {
            fs.rmSync(tmp, { 'recursive': true, 'force': true });
        }
    };
    const VIEW = /has\dMap, _ := reduced\[code\]\.\(map\[string\]any\)/;
    const HELPER = 'this.SafeString(GetValue(reduced[code], rateKey), "cost")';

    test('positive: the read inside the test reads the bound map view', () => {
        const out = print('            if (rateKey in reduced[code]) {\n                const previous = this.safeString (reduced[code][rateKey], \'cost\');\n                reduced[code][rateKey] = { \'cost\': previous };\n            }\n');
        expect(out).toMatch(/has\dMap, _ := reduced\[code\]\.\(map\[string\]any\)/);
        expect(out).toMatch(/this\.SafeString\(has\dMap\[rateKey\], "cost"\)/);
        expect(out).not.toContain('GetValue(reduced[code]');
    });
    test('negative: a read outside the tested block keeps the helper', () => {
        const out = print('            if (rateKey in reduced[code]) {\n                this.other (rateKey);\n            } else {\n                const previous = this.safeString (reduced[code][rateKey], \'cost\');\n                this.other (previous);\n            }\n');
        expect(out).toMatch(VIEW);
        expect(out).toContain(HELPER);
    });
    test('negative: a slot replaced inside the block keeps the helper', () => {
        const out = print('            if (rateKey in reduced[code]) {\n                reduced[code] = {};\n                const previous = this.safeString (reduced[code][rateKey], \'cost\');\n                this.other (previous);\n            }\n');
        expect(out).toMatch(VIEW);
        expect(out).toContain(HELPER);
    });
    test('negative: another slot of the same map keeps the helper', () => {
        const out = print('            if (rateKey in reduced[code]) {\n                const previous = this.safeString (reduced[code2][rateKey], \'cost\');\n                this.other (previous);\n            }\n');
        expect(out).toMatch(VIEW);
        expect(out).toContain('this.SafeString(GetValue(reduced[code2], rateKey), "cost")');
    });
    test('negative: a key of unknown kind keeps the helper', () => {
        const out = print('            if (rateKey in reduced[code]) {\n                const previous = this.safeString (reduced[code][anyKey], \'cost\');\n                this.other (previous);\n            }\n');
        expect(out).toMatch(VIEW);
        expect(out).toContain('this.SafeString(GetValue(reduced[code], anyKey), "cost")');
    });
    test('negative: a read that is not a safe reader receiver keeps the helper', () => {
        const out = print('            if (rateKey in reduced[code]) {\n                this.other (reduced[code][rateKey]);\n            }\n');
        expect(out).toMatch(VIEW);
        expect(out).toContain('this.Other(GetValue(reduced[code], rateKey))');
    });
});
