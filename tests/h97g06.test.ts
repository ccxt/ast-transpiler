import fs from 'fs';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const tmp = path.join (__dirname, 'files', 'tmp-h97g06-' + (process.env.JEST_WORKER_ID || '0'));

const source = `
type Str = string | undefined;
type Dict = { [key: string]: any };
class Base {
    timeframes: Dict = {};
    safeString (d: any, k: any, def: Str = undefined): Str { return undefined; }
    valueIsDefined (v: any): boolean { return v !== undefined; }
}
export class Demo extends Base {
    findTimeframe (timeframe: Str, timeframes: Dict = undefined): Str {
        const keys = Object.keys (this.timeframes);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            if (this.safeString (this.timeframes, key) === timeframe) {
                return key;
            }
        }
        return undefined;
    }
    shortenSlug (slug: Str): Str {
        return slug;
    }
    filterByValue (rows: any[], field: string, value: Str = undefined): any[] {
        const valueIsDefined = this.valueIsDefined (value);
        const result = [];
        for (let i = 0; i < rows.length; i++) {
            const same = this.safeString (rows[i], field) === value;
            if (!valueIsDefined || same) {
                result.push (rows[i]);
            }
        }
        return result;
    }
    opaque (v: any): boolean { return v !== undefined; }
    filterByOpaque (rows: any[], value: Str = undefined): boolean {
        return this.opaque (value);
    }
    caller (message: Dict, flag: boolean, raw: any) {
        let interval = '';
        if (flag) {
            interval = 'a';
        } else {
            interval = 'b';
        }
        const one = this.findTimeframe (interval);
        const ptr = this.safeString (message, 'k');
        const two = this.findTimeframe (ptr);
        const three = this.findTimeframe (undefined);
        const four = this.shortenSlug (interval);
        return [ one, two, three, four ];
    }
}
`;

describe ('h97g06: read-only nullable string slots and ValueIsDefined consumers', () => {
    let out = '';
    beforeAll (() => {
        const root = path.join (tmp, 'ts', 'src');
        fs.mkdirSync (root, { recursive: true });
        const file = path.join (root, 'demo.ts');
        fs.writeFileSync (file, source);
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'unifiedNullableStringParams': { 'findTimeframe': [ 0 ], 'shortenSlug': [ 0 ] } } });
        installCcxtGoHooks (t.goTranspiler);
        out = t.transpileGoByPath (file).content;
    });
    afterAll (() => fs.rmSync (tmp, { recursive: true, force: true }));

    test ('a reassigned Go string local is handed to the comparing slot by address', () => {
        expect (out).toContain ('FindTimeframe(timeframe *string');
        expect (out).toContain ('this.FindTimeframe(&interval)');
        expect (out).not.toContain ('this.FindTimeframe(SafeStringPtr(interval))');
    });

    test ('a pointer and an absent argument pass unchanged', () => {
        expect (out).toContain ('this.FindTimeframe(ptr)');
        expect (out).toContain ('this.FindTimeframe(nil)');
    });

    test ('a slot that may keep the pointer still copies a reassigned local', () => {
        expect (out).toContain ('this.ShortenSlug(SafeStringPtr(interval))');
        expect (out).not.toContain ('this.ShortenSlug(&interval)');
    });

    test ('a defaulted Str read through ValueIsDefined binds *string', () => {
        expect (out).toContain ('var value *string = GetArgStringPtr(optionalArgs, 0, nil)');
        expect (out).toContain ('this.ValueIsDefined(value)');
    });

    test ('a defaulted Str handed to an unknown consumer keeps its box', () => {
        const at = out.indexOf ('FilterByOpaque(');
        const body = out.slice (at, out.indexOf ('\n}', at));
        expect (body).toContain ('value := GetArg(optionalArgs, 0, nil)');
        expect (body).not.toContain ('GetArgStringPtr');
    });
});
