import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn () }));

// `const xs = e['k']; xs.push (v)` on a const map local read out of a map slot: both locals take their Go types
describe ('go list alias of a map slot appends natively', () => {
    const BASE = 'export type Dict = { [key: string]: any };\n'
        + 'export default class Exchange {\n'
        + '    safeDict (o: any, k: any, d: any = undefined): any { return o[k]; }\n'
        + '    safeString (o: any, k: any, d: any = undefined): string { return o[k]; }\n'
        + '}\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h59g01-'));
        const cwd = process.cwd ();
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), BASE);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange, { Dict } from \'./base/Exchange.js\';\n' + body);
            process.chdir (dir);
            const config: any = { 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } };
            return new Transpiler (config).transpileGoByPath (file).content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const method = (lines: string[]) => 'export default class x extends Exchange {\n'
        + '    f (rows: any[], v: any) {\n'
        + '        const groups: Dict = {};\n'
        + '        for (let i = 0; i < rows.length; i++) {\n'
        + '            const key: string = this.safeString (rows[i], \'id\', \'\');\n'
        + lines.map ((l) => '            ' + l + '\n').join ('')
        + '        }\n'
        + '        return groups;\n'
        + '    }\n'
        + '}\n';
    const SEED = [ 'if (!(key in groups)) {', '    groups[key] = { \'list\': [] };', '}' ];
    test ('a slot read owner and a push only alias: comma-ok reads, append, store back', () => {
        const out = print (method ([ ...SEED, 'const entry = groups[key];', 'const list = entry[\'list\'];', 'list.push (v);' ]));
        expect (out).toContain ('var entry, _ = groups[key].(map[string]any)');
        expect (out).toContain ('var list, listIsList = entry["list"].([]any)');
        expect (out).toMatch (/if listIsList \{\n\t+list = append\(list, v\)\n\t+entry\["list"\] = list\n\t+\}/);
        expect (out).not.toContain ('AppendToArray');
    });
    test ('a source that stores the alias back keeps one guarded store', () => {
        const out = print (method ([ ...SEED, 'const entry = groups[key];', 'const list = entry[\'list\'];', 'list.push (v);', 'entry[\'list\'] = list;' ]));
        expect (out).toMatch (/if listIsList \{\n\t+list = append\(list, v\)\n\t+\}\n\t+if listIsList \{\n\t+entry\["list"\] = list\n\t+\}/);
        expect (out.split ('entry["list"] = list').length).toBe (2);
        expect (out).not.toContain ('AppendToArray');
        expect (out).not.toContain ('AddElementToObject(entry');
    });
    test ('an object-defaulted safeDict owner: comma-ok read with the default filled in when absent', () => {
        const out = print (method ([ 'const entry: Dict = this.safeDict (groups, key, { \'id\': key, \'list\': [] });', 'const list = entry[\'list\'];', 'list.push (v);', 'entry[\'list\'] = list;', 'groups[key] = entry;' ]));
        expect (out).toMatch (/var entry, _ = groups\[key\]\.\(map\[string\]any\)\n\t+if entry == nil \{\n\t+entry = map\[string\]any\{/);
        expect (out).toContain ('var list, listIsList = entry["list"].([]any)');
        expect (out).not.toContain ('this.SafeDict(groups');
        expect (out).not.toContain ('AppendToArray');
    });
    test ('a safeDict owner without a default keeps the box (absent is nil)', () => {
        const out = print (method ([ 'const entry = this.safeDict (groups, key);', 'const list = entry[\'list\'];', 'list.push (v);' ]));
        expect (out).not.toContain ('listIsList');
        expect (out).toContain ('AppendToArray(&list, v)');
    });
    test ('an alias that is read elsewhere keeps the box', () => {
        const out = print (method ([ ...SEED, 'const entry = groups[key];', 'const list = entry[\'list\'];', 'list.push (v);', 'rows.push (list);' ]));
        expect (out).not.toContain ('listIsList');
        expect (out).toContain ('AppendToArray(&list, v)');
    });
    test ('a rebindable alias or owner keeps the box', () => {
        const a = print (method ([ ...SEED, 'const entry = groups[key];', 'let list = entry[\'list\'];', 'list.push (v);' ]));
        const b = print (method ([ ...SEED, 'let entry = groups[key];', 'const list = entry[\'list\'];', 'list.push (v);' ]));
        expect (a).toContain ('AppendToArray(&list, v)');
        expect (b).toContain ('AppendToArray(&list, v)');
    });
    test ('a store back that precedes a push, or targets another slot, keeps the box', () => {
        const a = print (method ([ ...SEED, 'const entry = groups[key];', 'const list = entry[\'list\'];', 'entry[\'list\'] = list;', 'list.push (v);' ]));
        const b = print (method ([ ...SEED, 'const entry = groups[key];', 'const list = entry[\'list\'];', 'list.push (v);', 'entry[\'other\'] = list;' ]));
        expect (a).toContain ('AppendToArray(&list, v)');
        expect (b).toContain ('AppendToArray(&list, v)');
    });
    test ('a taken guard name keeps the box', () => {
        const out = print (method ([ ...SEED, 'const listIsList = true;', 'const entry = groups[key];', 'const list = entry[\'list\'];', 'list.push (v);', 'if (listIsList) { continue; }' ]));
        expect (out).toContain ('AppendToArray(&list, v)');
    });
});
