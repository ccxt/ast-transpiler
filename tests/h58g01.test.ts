import fs from 'fs';
import path from 'path';
import {
    Transpiler,
    installCcxtGoHooks,
    installCcxtGoLocalTypes,
    installCcxtGoIndexableTypes,
    installCcxtGoParamTypes,
    installCcxtGoDictParams,
    installFmGo5OG02,
} from '../src/transpiler';

const tmp = path.join (__dirname, 'files', 'tmp-h58g01-' + (process.env.JEST_WORKER_ID || '0'));

function makeTranspiler () {
    const t = new Transpiler ({ go: { useTypeScriptChecker: true } });
    installCcxtGoLocalTypes (t.goTranspiler);
    installCcxtGoIndexableTypes (t.goTranspiler);
    installCcxtGoParamTypes (t.goTranspiler, {});
    installCcxtGoDictParams (t.goTranspiler);
    installCcxtGoHooks (t.goTranspiler);
    installFmGo5OG02 (t.goTranspiler);
    return t;
}

function emit (name: string, body: string): string {
    const root = path.join (tmp, name, 'ts', 'src');
    fs.mkdirSync (root, { recursive: true });
    const file = path.join (root, 'demo.ts');
    fs.writeFileSync (file, `
type Str = string | undefined;
type Num = number | undefined;
type Strings = string[] | undefined;
class NotSupported extends Error {}
class Base {
    id: string = '';
    safeString (d: any, k: string): Str { return undefined; }
    safeNumber (d: any, k: any): Num { return undefined; }
    safeStringList (d: any, k: any): Strings { return undefined; }
    other (s: any): void {}
    async fetchWebEndpoint (a: string, b: string, c: boolean, d: string): Promise<any> { return undefined; }
}
export class Demo extends Base {
${body}
}
`);
    return makeTranspiler ().transpileGoByPath (file).content;
}

const helperSplit = /(?<![A-Za-z_.])Split\(/;

describe ('Go: typeof-narrowed and nil-guarded string split operands', () => {
    afterAll (() => fs.rmSync (tmp, { recursive: true, force: true }));

    const caller = `
    run (x: any): any {
        return this.parseIds (x);
    }`;

    test ('typeof string then-block: every use a split receiver reads the comma-ok temp', () => {
        const plain = emit ('then-plain', `
    parseIds (ids: any): Strings {
        // one id or many
        if (typeof ids === 'string') {
            return ids.split (',');
        } else {
            return this.safeStringList ([ ids ], [ 0 ]);
        }
    }${caller}`);
        expect (plain).toMatch (/\/\/ one id or many\n\s*if idsStr, ok := ids\.\(string\); ok \{/);
        expect (plain).toContain ('if idsStr, ok := ids.(string); ok {');
        expect (plain).toContain ('return strings.Split(idsStr, ",")');
        expect (plain).toContain ('} else {');
        expect (plain).not.toMatch (helperSplit);
        expect (plain).not.toContain ('IsString(');
        const guarded = emit ('then-nil-and', `
    parseIds (ids: any): Strings {
        if ((ids !== undefined) && typeof ids === 'string') {
            return ids.split (',');
        } else {
            return this.safeStringList ([ ids ], [ 0 ]);
        }
    }${caller}`);
        expect (guarded).toContain ('if idsStr, ok := ids.(string); ok {');
        expect (guarded).toContain ('return strings.Split(idsStr, ",")');
        expect (guarded).not.toMatch (helperSplit);
        const assigned = emit ('then-assign', `
    parseWsOldTrade (trade: any, market: any = undefined) {
        let tradeParts = trade;
        if (typeof trade === 'string') {
            tradeParts = trade.split (':');
        }
        return this.safeString (tradeParts, '0');
    }
    run (x: any): any {
        return this.parseWsOldTrade (x);
    }`);
        expect (assigned).toContain ('if tradeStr, ok := trade.(string); ok {');
        expect (assigned).toContain ('tradeParts = strings.Split(tradeStr, ":")');
        expect (assigned).not.toMatch (helperSplit);
    });

    test ('typeof string then-block: another use, a rewrite or a non-string separator keeps the helper', () => {
        const otherUse = emit ('then-other-use', `
    parseIds (ids: any): Strings {
        if (typeof ids === 'string') {
            this.other (ids);
            return ids.split (',');
        } else {
            return this.safeStringList ([ ids ], [ 0 ]);
        }
    }${caller}`);
        expect (otherUse).toContain ('IsString(ids)');
        expect (otherUse).toContain ('Split(ids, ",")');
        expect (otherUse).not.toContain ('idsStr');
        const rewritten = emit ('then-rewrite', `
    parseIds (ids: any): Strings {
        if (typeof ids === 'string') {
            ids = this.safeString (ids, 'a');
            return ids.split (',');
        } else {
            return this.safeStringList ([ ids ], [ 0 ]);
        }
    }${caller}`);
        expect (rewritten).toContain ('IsString(ids)');
        expect (rewritten).toMatch (helperSplit);
        expect (rewritten).not.toContain ('idsStr');
        const anySep = emit ('then-any-sep', `
    parseIds (ids: any, sep: any): Strings {
        if (typeof ids === 'string') {
            return ids.split (sep);
        } else {
            return this.safeStringList ([ ids ], [ 0 ]);
        }
    }
    run (x: any, y: any): any {
        return this.parseIds (x, y);
    }`);
        expect (anySep).toContain ('IsString(ids)');
        expect (anySep).toContain ('Split(ids, sep)');
        expect (anySep).not.toContain ('idsStr');
    });

    const web = (split: string, extra = '') => `
    async fetchMarketsFromWeb (params = {}) {
        const data = await this.fetchWebEndpoint ('fetchMarkets', 'webGetRestApi', false, '<h1>');
        const error = this.id + ' fetchMarketsFromWeb() failed';
        if (typeof data !== 'string') {
            throw new NotSupported (error);
        }${extra}
        const tables = ${split};
        return tables;
    }`;

    test ('typeof early exit: later splits of the awaited box read the comma-ok temp', () => {
        for (const [ name, split ] of [ [ 'early-cast', "(data as string).split ('tbody>')" ], [ 'early-bare', "data.split ('tbody>')" ] ]) {
            const go = emit (name, web (split));
            expect (go).toContain ('dataStr, isDataStr := data.(string)');
            expect (go).toMatch (/if !isDataStr \{\n\s+panic\(NotSupported\(error\)\)\n\s+\}/);
            expect (go).toContain ('var tables []string = strings.Split(dataStr, "tbody>")');
            expect (go).not.toMatch (helperSplit);
            expect (go).not.toContain ('IsString(');
        }
    });

    test ('typeof early exit: the box rewritten after the guard keeps the helper', () => {
        const go = emit ('early-rewrite', web ("(data as string).split ('tbody>')", "\n        data = this.safeString (params, 'a');"));
        expect (go).not.toContain ('dataStr');
        expect (go).toMatch (helperSplit);
    });

    const safeNumber = (guard: string) => `
    parseSafeNumber (value: Str = undefined): Num {
        ${guard}
        let parts = (value as string).split (',');
        const valueOption: Str = parts.join ('');
        parts = (valueOption as string).split (' ');
        return this.safeNumber (parts, 0);
    }
    parseMarket (market: any): any {
        return [ this.parseSafeNumber (this.safeString (market, 'baseTickSize')), this.parseSafeNumber (this.safeString (market, 'quoteTickSize')) ];
    }`;

    test ('a nil-guarded return of a Str parameter prints nil and leaves the parameter *string', () => {
        const go = emit ('nil-return', safeNumber ('if (value === undefined) {\n            return value;\n        }'));
        expect (go).toContain ('GetArgStringPtr(optionalArgs, 0, nil)');
        expect (go).toMatch (/if value == nil \{\n\s+return nil\n\s+\}/);
        expect (go).toContain ('strings.Split(*value, ",")');
        expect (go).not.toMatch (/return value\b/);
    });

    test ('an unguarded return of the Str parameter keeps the untyped binding', () => {
        const go = emit ('bare-return', safeNumber ('if (this.id === \'x\') {\n            return value;\n        }\n        if (value === undefined) {\n            return undefined;\n        }'));
        expect (go).toContain ('value := GetArg(optionalArgs, 0, nil)');
        expect (go).toContain ('return value');
        expect (go).not.toContain ('GetArgStringPtr(');
    });
});
