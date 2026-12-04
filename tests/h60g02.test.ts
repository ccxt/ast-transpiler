import fs from 'fs';
import path from 'path';
import {
    Transpiler,
    installCcxtGoHooks,
    installCcxtGoLocalTypes,
    installCcxtGoIndexableTypes,
    installCcxtGoParamTypes,
    installCcxtGoDictParams,
} from '../src/transpiler';

const tmp = path.join (__dirname, 'files', 'tmp-h60g02-' + (process.env.JEST_WORKER_ID || '0'));

function makeTranspiler () {
    const t = new Transpiler ({ go: { useTypeScriptChecker: true } });
    installCcxtGoLocalTypes (t.goTranspiler);
    installCcxtGoIndexableTypes (t.goTranspiler);
    installCcxtGoParamTypes (t.goTranspiler, {});
    installCcxtGoDictParams (t.goTranspiler);
    installCcxtGoHooks (t.goTranspiler);
    return t;
}

function emit (name: string, body: string, dir = 'base', copy = false, sibling = ''): string {
    const root = path.join (tmp, name, 'ts', 'src', dir);
    fs.mkdirSync (root, { recursive: true });
    const file = path.join (root, copy ? ('Demo.nooverloads.' + String (process.pid) + '.ts') : 'Demo.ts');
    if (sibling !== '') {
        fs.writeFileSync (path.join (tmp, name, 'ts', 'src', 'venue.ts'), sibling);
    }
    const source = `
type Str = string | undefined;
type Dict = { [key: string]: any };
class Base {
    id: string = '';
    options: Dict = {};
    safeString (d: any, k: any, def: Str = undefined): Str { return undefined; }
    safeString2 (d: any, k: any, k2: any, def: Str = undefined): Str { return undefined; }
    safeDict (d: any, k: any, def: any = undefined): Dict { return undefined; }
    safeList (d: any, k: any, def: any = undefined): any[] { return undefined; }
}
export class Demo extends Base {
${body}
}
`;
    fs.writeFileSync (path.join (root, 'Demo.ts'), source);
    fs.writeFileSync (file, source);
    return makeTranspiler ().transpileGoByPath (file).content;
}

const invert = (arg: string) => `
    init () {
        this.options['networksById'] = this.invertFlatStringDictionary (${arg});
    }

    invertFlatStringDictionary (dict: Dict): Dict {
        const reversed: Dict = {};
        const keys = Object.keys (dict);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            const value = dict[key];
            if (typeof value === 'string') {
                reversed[value] = key;
            }
        }
        return reversed;
    }`;

const tags = (list: string, decl = 'const') => `
    label (event: Dict): string {
        ${decl} eventTags = ${list};
        let tagLabel = '';
        for (let ti = 0; ti < eventTags.length; ti++) {
            const tag = eventTags[ti];
            if (typeof tag === 'string') {
                tagLabel = this.safeString (eventTags, ti, '');
            } else {
                tagLabel = this.safeString2 (tag, 'slug', 'title', '');
            }
        }
        return tagLabel;
    }`;

describe ('Go: typeof string on a slot of a plain-valued table', () => {
    afterAll (() => fs.rmSync (tmp, { recursive: true, force: true }));

    test ('a slot of the options networks table reads the comma-ok assertion', () => {
        const go = emit ('networks', invert ("this.safeDict (this.options, 'networks', {})"));
        // Binding valueStr lets the branch write reversed[valueStr] directly without AddElementToObject
        expect (go).toContain ('if valueStr, isStr := value.(string); isStr {');
        expect (go).toContain ('reversed[valueStr] = key');
        expect (go).not.toContain ('IsString(');
    });

    test ('an element of a unified tags list reads the comma-ok assertion', () => {
        const go = emit ('tags', tags ("this.safeList (event, 'tags', [])"));
        expect (go).toContain ('if _, isStr := tag.(string); isStr {');
        expect (go).not.toContain ('IsString(');
    });

    test ('the overload-stripped copy of the base file reads the same assertion', () => {
        const go = emit ('copy', invert ("this.safeDict (this.options, 'networks', {})"), 'base', true);
        expect (go).toContain ('if valueStr, isStr := value.(string); isStr {');
        expect (go).toContain ('reversed[valueStr] = key');
        expect (go).not.toContain ('IsString(');
    });

    test ('a caller in another file gets no native slot read', () => {
        const sibling = "import { Demo } from './base/Demo.js';\nexport class venue extends Demo {\n    run (d: any) {\n        return this.invertFlatStringDictionary (d);\n    }\n}\n";
        const go = emit ('sibling', invert ("this.safeDict (this.options, 'networks', {})"), 'base', false, sibling);
        expect (go).toContain ('var value any = GetValue(dict, key)');
        expect (go).not.toContain ('dict[key]');
    });

    test ('another options table keeps the helper', () => {
        expect (emit ('othertable', invert ("this.safeDict (this.options, 'accounts', {})"))).toContain ('IsString(value)');
    });

    test ('a networks table of another owner gets no native slot read', () => {
        // the parameter stays untyped, so the slot is read through the dereferencing GetValue
        const go = emit ('otherowner', invert ("this.safeDict (this.safeDict (this.options, 'x'), 'networks', {})"));
        expect (go).toContain ('var value any = GetValue(dict, key)');
        expect (go).not.toContain ('dict[key]');
    });

    test ('a method with no caller keeps the helper', () => {
        const body = invert ('{}').split ('\n').slice (4).join ('\n');
        expect (emit ('nocaller', body)).toContain ('IsString(value)');
    });

    test ('a second caller with an unproven table gets no native slot read', () => {
        const body = invert ("this.safeDict (this.options, 'networks', {})") + `
    other (d: Dict) {
        return this.invertFlatStringDictionary (d);
    }`;
        const go = emit ('mixedcallers', body);
        expect (go).toContain ('var value any = GetValue(dict, key)');
        expect (go).not.toContain ('dict[key]');
    });

    test ('a list read under another key keeps the helper', () => {
        expect (emit ('otherlist', tags ("this.safeList (event, 'labels', [])"))).toContain ('IsString(tag)');
    });

    test ('a reassignable tags list keeps the helper', () => {
        expect (emit ('lettags', tags ("this.safeList (event, 'tags', [])", 'let'))).toContain ('IsString(tag)');
    });

    test ('a venue file keeps the helper', () => {
        expect (emit ('venue', tags ("this.safeList (event, 'tags', [])"), 'prediction')).toContain ('IsString(tag)');
    });
});
