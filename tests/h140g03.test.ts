import fs from 'fs';
import path from 'path';
import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler';

describe ('h140g03: Go Capitalize package helper removal (BaseExchange.Capitalize preserved)', () => {
    test ('positive: bare capitalize call is no longer classified via dead GO_HELPER_RETURN_TYPES entry', () => {
        const t = new Transpiler ({ go: { useTypeScriptChecker: false } });
        const out = t.transpileGo ([
            'function demo (s: any) {',
            '    const c = capitalize (s);',
            '    return c;',
            '}',
        ].join ('\n') + '\n').content;
        expect (out).toContain ('var c any = Capitalize(s)');
        expect (out).not.toContain ('var c string = Capitalize(s)');
    });

    test ('positive: this.capitalize and exchange.capitalize keep concrete string typing on BaseExchange.Capitalize', () => {
        const t = new Transpiler ({ go: { useTypeScriptChecker: false } });
        installCcxtGoLocalTypes (t.goTranspiler);
        const classOut = t.transpileGo ([
            'class Exchange {',
            '    capitalize (s: any): string { return s; }',
            '}',
            'class Demo extends Exchange {',
            '    run (side: string) {',
            '        const cap = this.capitalize (side);',
            '        return cap;',
            '    }',
            '}',
        ].join ('\n') + '\n').content;
        const runBody = classOut.slice (classOut.indexOf ('func (this *Demo) Run'));
        expect (runBody).toContain ('var cap string = this.Capitalize(side)');
        expect (runBody).not.toMatch (/(?<![.\w])Capitalize\(/);
        const testOut = t.transpileGo ([
            'function testCap (exchange: any, key: string) {',
            '    const upper = exchange.capitalize (key);',
            '    return upper;',
            '}',
        ].join ('\n') + '\n').content;
        expect (testOut).toContain ('var upper string = exchange.Capitalize(key)');
        expect (testOut).not.toMatch (/(?<![.\w])Capitalize\(/);
    });

    test ('negative: integration go helpers.go does not define or call standalone Capitalize', () => {
        const helpersSrc = fs.readFileSync (path.join (__dirname, 'integration', 'go', 'helpers.go'), 'utf8');
        expect (helpersSrc).not.toMatch (/\bCapitalize\(/);
    });
});
