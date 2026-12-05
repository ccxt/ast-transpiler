import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// string lists built from nil-guarded numberToString locals or read through safeStringList join with strings.Join
describe ('h60g03: guarded numberToString pushes and safeStringList joins', () => {
    const HEAD = 'type Dict = { [key: string]: any };\nclass BaseExchange {\n'
        + '    safeNumber (o: any, k: any, d: number = undefined): number { return d; }\n'
        + '    numberToString (x: any): string | undefined { return undefined; }\n'
        + '    safeList (o: any, k: any, d: any[] = undefined): any[] { return d; }\n'
        + '    safeStringList (o: any, keys: any[]): string[] | undefined { return undefined; }\n'
        + '    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h60g03-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\ntype Dict = { [key: string]: any };\nexport default class x extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            const out = t.transpileGoByPath (file).content;
            if (process.env.H60G03_DUMP) { fs.appendFileSync (process.env.H60G03_DUMP, '=====\n' + body + '-----\n' + out + '\n'); }
            return out;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const pusher = (decl: string, push: string): string => '    f (row: Dict): string {\n'
        + '        const parts: string[] = [];\n'
        + '        ' + decl + ' price = this.numberToString (this.safeNumber (row, \'p\'));\n'
        + push
        + '        return parts.join (\':\');\n    }\n';
    const GUARDED = '        if (price !== undefined) {\n            parts.push (price);\n        }\n';
    test ('a numberToString local pushed under its own nil guard keeps the list a []string', () => {
        const out = print (pusher ('const', GUARDED));
        expect (out).toContain ('var parts []string = []string{}');
        expect (out).toContain ('parts = append(parts, *price)');
        expect (out).toContain ('strings.Join(parts, ":")');
    });
    test ('negative: an unguarded numberToString push may hold nil, so the list stays boxed', () => {
        const out = print (pusher ('const', '        parts.push (price);\n'));
        expect (out).not.toContain ('var parts []string');
        expect (out).not.toContain ('append(parts, *price)');
        expect (out).not.toContain ('strings.Join(parts');
    });
    test ('negative: a rebound numberToString local is not proven by an earlier guard', () => {
        const out = print (pusher ('let', '        if (price !== undefined) {\n            price = this.numberToString (this.safeNumber (row, \'q\'));\n            parts.push (price);\n        }\n'));
        expect (out).not.toContain ('append(parts, *price)');
    });
    const reader = (read: string, use: string): string => '    g (row: Dict): string {\n'
        + '        const names = ' + read + ';\n'
        + '        let joined = \'\';\n'
        + use
        + '        return joined;\n    }\n';
    const JOIN = '        if (names !== undefined) {\n            joined = names.join (\',\');\n        }\n';
    test ('a safeStringList local joined under its nil guard is a []string joined natively', () => {
        const out = print (reader ('this.safeStringList (row, [ \'names\' ])', JOIN));
        expect (out).toContain ('var names []string = this.SafeStringList(row, []any{"names"})');
        expect (out).toContain ('if names != nil {');
        expect (out).toContain ('joined = strings.Join(names, ",")');
    });
    test ('negative: a plain safeList read keeps the helper', () => {
        const out = print (reader ('this.safeList (row, \'names\', [])', '        joined = names.join (\',\');\n'));
        expect (out).not.toContain ('strings.Join(names');
        expect (out).toContain ('Join(names, ",")');
    });
    test ('negative: a safeStringList local that escapes into a call keeps the box', () => {
        const out = print (reader ('this.safeStringList (row, [ \'names\' ])', JOIN + '        this.keep (names);\n'));
        expect (out).not.toContain ('var names []string');
        expect (out).not.toContain ('strings.Join(names');
    });
    test ('negative: a safeStringList local with an element write keeps the box', () => {
        const out = print (reader ('this.safeStringList (row, [ \'names\' ])', JOIN + '        names[0] = \'x\';\n'));
        expect (out).not.toContain ('var names []string');
    });
});
