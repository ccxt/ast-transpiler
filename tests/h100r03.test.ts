import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock ('module', () => ({ __esModule: true, default: jest.fn () }));

// prediction-tier reads of `this.outcomes` and `this.outcomesById` (`Option<Dict>`) with a string key read the field directly
const files: Record<string, string> = {
    'ts/src/base/Exchange.ts': 'export interface Dict { [key: string]: any }\nexport type Str = string | undefined;\n' +
        'export default class Exchange {\n    outcomes: Dict = undefined;\n    outcomesById: Dict = undefined;\n    otherMap: Dict = undefined;\n' +
        '    hold (x: any): any { return x; }\n    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n    safeDict (o: any, k: any, d: Dict = undefined): Dict { return o; }\n}\n',
    'ts/src/prediction/pvenue.ts': "import Exchange from '../base/Exchange.js';\nimport type { Dict, Str } from '../base/Exchange.js';\n" +
        'export default class pvenue extends Exchange {\n' +
        "    readOutcomesById (params: Dict = {}) {\n        const id = this.safeString (params, 'id');\n        const byId = this.safeDict (this.outcomesById, id);\n        return (byId !== undefined) ? this.safeString (byId, 'label') : undefined;\n    }\n" +
        "    readOutcomes (key: string) {\n        const outMap = this.safeDict (this.outcomes, key, {});\n        return this.safeString (outMap, 'label');\n    }\n" +
        "    readBoxedKey (params: Dict = {}) {\n        const id = this.safeString (params, 'id');\n        const boxed = this.safeDict (this.outcomesById, this.hold (id));\n        return (boxed !== undefined) ? this.safeString (boxed, 'label') : undefined;\n    }\n" +
        "    readOtherField (key: string) {\n        const other = this.safeDict (this.otherMap, key);\n        return (other !== undefined) ? this.safeString (other, 'label') : undefined;\n    }\n" +
        "    readNonEmptyDefault (key: string) {\n        const dflt = this.safeDict (this.outcomesById, key, { 'a': 1 });\n        return this.safeString (dflt, 'label');\n    }\n" +
        '}\n',
    'ts/src/venue.ts': "import Exchange from './base/Exchange.js';\nimport type { Dict } from './base/Exchange.js';\n" +
        'export default class venue extends Exchange {\n' +
        "    readOutsidePrediction (key: string) {\n        const restOut = this.safeDict (this.outcomesById, key);\n        return (restOut !== undefined) ? this.safeString (restOut, 'label') : undefined;\n    }\n" +
        '}\n',
};

describe ('h100r03: rust prediction-tier reads of this.outcomes and this.outcomesById', () => {
    let predOut = '';
    let restOut = '';
    beforeAll (() => {
        const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h100r03-'));
        for (const [ rel, text ] of Object.entries (files)) {
            fs.mkdirSync (path.dirname (path.join (root, rel)), { recursive: true });
            fs.writeFileSync (path.join (root, rel), text);
        }
        const t = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
        predOut = t.transpileRustByPath (path.join (root, 'ts/src/prediction/pvenue.ts')).content;
        restOut = t.transpileRustByPath (path.join (root, 'ts/src/venue.ts')).content;
        fs.rmSync (root, { recursive: true, force: true });
    });
    const line = (src: string, name: string): string => src.split ('\n').find ((l) => new RegExp ('let (mut )?' + name + '\\b').test (l)) ?? '';
    test ('positive: optional read of this.outcomesById reads the Option<Dict> field natively', () => {
        expect (line (predOut, 'byId')).toContain ('(if let Some(__d) = &self.outcomes_by_id { if let Some(Value::Dict(__m)) = __d.get(id.as_deref().unwrap_or("null")) { Some(std::sync::Arc::clone(__m)) } else { None } } else { None })');
    });
    test ('positive: empty-default read of this.outcomes reads the Option<Dict> field natively', () => {
        expect (line (predOut, 'outMap')).toContain ('(if let Some(__d) = &self.outcomes { if let Some(Value::Dict(__m)) = __d.get(key.as_str().unwrap_or_default()) { std::sync::Arc::clone(__m) } else { Default::default() } } else { Default::default() })');
    });
    test ('negative: boxed key keeps the safe_dict reader', () => {
        expect (line (predOut, 'boxed')).not.toContain ('if let Some(__d) = &self.outcomes_by_id');
    });
    test ('negative: unrelated field keeps the safe_dict reader', () => {
        expect (line (predOut, 'other')).not.toContain ('if let Some(__d) = &self.');
    });
    test ('negative: non-empty default keeps the safe_dict reader', () => {
        expect (line (predOut, 'dflt')).not.toContain ('if let Some(__d) = &self.outcomes_by_id');
    });
    test ('negative: REST venue outside prediction tier does not fire', () => {
        expect (line (restOut, 'restOut')).not.toContain ('if let Some(__d) = &self.outcomes_by_id');
    });
});
