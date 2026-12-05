import { Transpiler, installCcxtGoHooks } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

describe('go Dict local read from a typed map local and a parseBalance delegate print without MapTyped', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h98g03-'));
    afterAll(() => { fs.rmSync(tmp, { 'recursive': true, 'force': true }); });
    const run = (members: string): string => {
        const dir = fs.mkdtempSync(path.join(tmp, 'case-'));
        fs.mkdirSync(path.join(dir, 'ts', 'src'), { 'recursive': true });
        const file = path.join(dir, 'ts', 'src', 'venue.ts');
        fs.writeFileSync(file, 'type Dict = { [key: string]: any };\ntype Str = string | undefined;\ntype Balances = { [key: string]: any };\nclass Exchange {\n    safeList (a: any, b: any, c: any = undefined): any[] { return a; }\n    safeDict (a: any, b: any, c: any = undefined): Dict { return a; }\n    safeString (a: any, b: any, c: any = undefined): Str { return a; }\n    extend (a: any, b: any): any { return a; }\n    parseBalance (response: Dict): Balances { return response; }\n    parseOther (response: Dict): any { return response; }\n}\n'
            + 'class venue extends Exchange {\n' + members + '}\n');
        const inst: any = new Transpiler({ verbose: false, go: { parser: { NUM_LINES_END_FILE: 0 }, asyncMethodSuffix: 'Async' } });
        installCcxtGoHooks(inst.goTranspiler);
        return inst.transpileGoByPath(file).content;
    };
    const ladder = (head: string, decl: string) => "    handleLadder (sub: Dict, message: Dict) {\n" + head
        + "        const data = this.safeList (message, 'data', []);\n        for (let i = 0; i < data.length; i++) {\n            const entry = data[i];\n            const rowNumber = this.safeString (entry, 'row');\n            if (rowNumber === undefined) {\n                continue;\n            }\n            const rowId = 'r' + rowNumber;\n            ladder[rowId] = { 'price': this.safeString (entry, 'price') };\n        }\n"
        + "        const rowIds = Object.keys (ladder);\n        const out = [];\n        for (let i = 0; i < rowIds.length; i++) {\n            " + decl + "\n            out.push (this.safeString (row, 'price'));\n        }\n        return out;\n    }\n";
    const constLadder = "        const ladder = this.safeDict (sub, 'ladder', {});\n";
    test('an element-written map local read by an element of its key list is the comma-ok read', () => {
        const out = run(ladder(constLadder, 'const row = ladder[rowIds[i]];'));
        expect(out).toContain('\t\tvar row, _ = ladder[rowIds[i]].(map[string]any)\n');
        expect(out).not.toContain('MapTyped(GetValue(ladder');
        expect(out).not.toContain('MapTyped(ladder[');
    });
    test('a string local key reads the same way', () => {
        const out = run(ladder(constLadder, 'const rowKey = rowIds[i];\n            const row = ladder[rowKey];'));
        expect(out).toContain('\t\tvar row, _ = ladder[rowKey].(map[string]any)\n');
        expect(out).not.toContain('MapTyped(GetValue(ladder');
        expect(out).not.toContain('MapTyped(ladder[');
    });
    test('negative: a receiver that is not a const map local keeps its printed read', () => {
        const out = run(ladder('        const ladder: any = sub;\n', 'const row = ladder[rowIds[i]];'));
        expect(out).not.toContain('var row, _ = ladder[rowIds[i]].(map[string]any)');
    });
    test('negative: a key that is not a string (a missing or wrong-kind key) keeps the boxed read', () => {
        const out = run(ladder(constLadder, 'const row = ladder[out[i]];'));
        expect(out).not.toContain('var row, _ = ladder[out[i]].(map[string]any)');
    });
    test('negative: a reassigned (let) receiver is not proven by its declaration', () => {
        const out = run(ladder("        let ladder: any = this.safeDict (sub, 'ladder', {});\n        ladder = this.extend (ladder, {});\n", 'const row = ladder[rowIds[i]];'));
        expect(out).not.toContain('var row, _ = ladder[rowIds[i]].(map[string]any)');
    });
    const user = "    handleBalance (message: Dict) {\n        const parsed = this.parseWsBalance (message);\n        const keys = Object.keys (parsed);\n        return keys;\n    }\n";
    test('parseWsBalance returning parseBalance is declared map[string]any and read bare (fails on the base printer)', () => {
        const out = run(user + '    parseWsBalance (message: Dict): Balances {\n        return this.parseBalance (message);\n    }\n');
        expect(out).toMatch(/\) ParseWsBalance\(message [^)]*\) map\[string\]any \{/);
        expect(out).not.toContain('MapTyped(this.ParseWsBalance(');
    });
    test('negative: a parseWsBalance with any other body keeps the any return', () => {
        const other = run(user + '    parseWsBalance (message: Dict): Balances {\n        return this.parseOther (message);\n    }\n');
        expect(other).not.toMatch(/\) ParseWsBalance\(message [^)]*\) map\[string\]any \{/);
        const two = run(user + "    parseWsBalance (message: Dict): Balances {\n        const inner = this.safeDict (message, 'data');\n        return this.parseBalance (inner);\n    }\n");
        expect(two).not.toMatch(/\) ParseWsBalance\(message [^)]*\) map\[string\]any \{/);
        const nil = run(user + '    parseWsBalance (message: Dict): Balances {\n        return undefined;\n    }\n');
        expect(nil).not.toMatch(/\) ParseWsBalance\(message [^)]*\) map\[string\]any \{/);
    });
    const venue = (members: string): string => {
        const dir = fs.mkdtempSync(path.join(tmp, 'pair-'));
        const cwd = process.cwd();
        try {
            fs.mkdirSync(path.join(dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync(path.join(dir, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync(path.join(dir, 'ts', 'src', 'base', 'Exchange.ts'), 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\nclass BaseExchange {\n    omit (a: any, b: any): any { return a; }\n    safeString (a: any, b: any, c: any = undefined): Str { return a; }\n    handleSubTypeAndParams (a: string, b: any = undefined, c: any = {}): [Str, Dict] { return [ a, c ]; }\n}\nexport default BaseExchange;\n');
            const file = path.join(dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync(file, "import Exchange from './base/Exchange.js';\nimport type { Dict, Str } from './base/Exchange.js';\nclass x extends Exchange {\n" + members + '}\n');
            process.chdir(dir);
            const t: any = new Transpiler({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks(t.goTranspiler);
            return t.transpileGoByPath(file).content;
        } finally {
            process.chdir(cwd);
        }
    };
    const caller = "    run (params: Dict = {}) {\n        const [ productType, query ] = this.handleProduct (params);\n        return this.safeString (query, 'k', productType);\n    }\n";
    const handle = (ret: string, tail: string) => '    handleProduct (params: Dict = {}): ' + ret + " {\n        let subType: Str = undefined;\n        let rest = undefined;\n        [ subType, rest ] = this.handleSubTypeAndParams ('handleProduct', undefined, params);\n        const productType = this.safeString (rest, 'productType', subType);\n        rest = this.omit (rest, [ 'productType' ]);\n" + tail + '    }\n';
    test('a self-omitted params local returned as the map slot of a venue pair is declared the map (fails on the base printer)', () => {
        const out = venue(caller + handle('[Str, Dict]', '        return [ productType, rest ];\n'));
        expect(out).toContain('\tvar rest map[string]any = nil\n');
        expect(out).toMatch(/\treturn productType, rest\n/);
        expect(out).not.toContain('MapTyped(rest)');
    });
    test('negative: the local returned in the first slot keeps its box', () => {
        const out = venue(caller + handle('[Dict, Dict]', '        return [ rest, params ];\n'));
        expect(out).toContain('\tvar rest any = nil\n');
    });
    test('negative: a method that is not a venue pair keeps the box', () => {
        const out = venue(caller.replace('const [ productType, query ] = this.handleProduct (params);', 'const pair = this.handleProduct (params);\n        const productType = pair[0];\n        const query = pair[1];') + handle('any', '        return [ productType, rest ];\n'));
        expect(out).toContain('\tvar rest any = nil\n');
    });
});
