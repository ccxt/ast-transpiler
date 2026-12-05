import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SyntaxKind } from 'typescript/ast';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

// A list local filled from a typed source takes the list itself; anything unproven keeps the boxed conversion.
describe('rust list local taken from a typed source without a box round trip', () => {
    const printer: any = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } }).rustTranspiler;
    const take = (text: string) => printer.rustNativeListTake(undefined, text);
    const LIST = '        let mut row: crate::value::List = ';

    test('an element of a typed list is matched in place', () => {
        expect(take(LIST + 'rows.get(i as usize).cloned().unwrap_or(Value::Null).into_list()')).toBe(LIST + '(if let Some(Value::Arr(__l)) = rows.get(i as usize) { std::sync::Arc::clone(__l) } else { Default::default() })');
    });
    test('an entry of a typed map and an element of an optional list', () => {
        expect(take(LIST + 'byCode.get(code.as_deref().unwrap_or("")).cloned().unwrap_or(Value::Null).into_list()')).toBe(LIST + '(if let Some(Value::Arr(__l)) = byCode.get(code.as_deref().unwrap_or("")) { std::sync::Arc::clone(__l) } else { Default::default() })');
        expect(take(LIST + 'rows.as_deref().map(Vec::as_slice).unwrap_or_default().get(i as usize).cloned().unwrap_or(Value::Null).into_list()')).toContain('if let Some(Value::Arr(__l)) = rows.as_deref().map(Vec::as_slice).unwrap_or_default().get(i as usize) {');
    });
    test('an optional list or the empty list', () => {
        expect(take(LIST + '(if (response.is_some()) { response.clone().map_or(Value::Null, Value::Arr) } else { Value::from(vec![]) }).into_list()')).toBe(LIST + '(if (response.is_some()) { response.clone().unwrap_or_default() } else { Default::default() })');
        expect(take('            rows = (if is_true(&(isArray)) { response.map_or(Value::Null, Value::Arr) } else { Value::from(vec![]) }).into_list()')).toBe('            rows = (if is_true(&(isArray)) { response.unwrap_or_default() } else { Default::default() })');
    });
    test('a defaulted map read into an optional map', () => {
        const head = '        let mut result: Option<crate::value::Dict> = ';
        const boxed = head + '(match message.get("result") { Some(__v) if matches!(__v, Value::Dict(_)) => __v.clone(), _ => Value::Map({\n    let m = indexmap::IndexMap::new();\n    m\n}) }).into_opt_dict()';
        expect(take(boxed)).toBe(head + 'Some(if let Some(Value::Dict(__m)) = message.get("result") { std::sync::Arc::clone(__m) } else { Default::default() })');
    });
    test('an element of a boxed value keeps the conversion', () => {
        const boxed = LIST + 'rows.as_array().map(Vec::as_slice).unwrap_or_default().get(i as usize).cloned().unwrap_or(Value::Null).into_list()';
        expect(take(boxed)).toBe(boxed);
    });
    test('a fixed slot, a call result, a keyed helper read and a nested choice keep the conversion', () => {
        for (const rhs of [ 'pair.get(0).cloned().unwrap_or(Value::Null)', 'self.fetch_rows(&[params]).await', 'get_value(&rows, &Value::Int(i))', 'self.safe_list_k(&row, "k", &[])', '(if (a) { x.map_or(Value::Null, Value::Arr) } else { other })', '(if (a) { b } else { (if (c) { x.map_or(Value::Null, Value::Arr) } else { Value::from(vec![]) }) })' ]) {
            expect(take(LIST + rhs + '.into_list()')).toBe(LIST + rhs + '.into_list()');
        }
    });
    test('a copy of a local with no proven list declaration keeps the conversion', () => {
        const boxed = LIST + 'Value::from(&rows).into_list()';
        expect(take(boxed)).toBe(boxed);
    });
    test('a non-list target and a defaulted read with a non-empty default are untouched', () => {
        const dict = '        let mut row: crate::value::Dict = rows.get(i as usize).cloned().unwrap_or(Value::Null).into_dict()';
        expect(take(dict)).toBe(dict);
        const seeded = '        let mut result: Option<crate::value::Dict> = (match message.get("result") { Some(__v) if matches!(__v, Value::Dict(_)) => __v.clone(), _ => fallback }).into_opt_dict()';
        expect(take(seeded)).toBe(seeded);
    });

    test('a Promise.all list slot is matched in place, an unknown read keeps the conversion', () => {
        const own: any = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } }).rustTranspiler;
        own.rustPromiseAllListSlotKind = () => 'list';
        expect(own.printPromiseAllListSlot({}, 'open', 'pair.get(0).cloned().unwrap_or(Value::Null)', '    ')).toBe('    let mut open: crate::value::List = (if let Some(Value::Arr(__l)) = pair.get(0) { std::sync::Arc::clone(__l) } else { Default::default() })');
        expect(own.printPromiseAllListSlot({}, 'open', 'get_value(&pair, &Value::Int(0))', '    ')).toBe('    let mut open: crate::value::List = get_value(&pair, &Value::Int(0)).into_list()');
        own.rustPromiseAllListSlotKind = () => undefined;
        expect(own.printPromiseAllListSlot({}, 'open', 'pair.get(0).cloned().unwrap_or(Value::Null)', '    ')).toBeUndefined();
    });
    const emit = (body: string, dir = '') => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h60r04-'));
        const base = 'export interface Dict { [key: string]: any }\nexport type List = any[];\nexport default class Exchange {\n    symbols: string[] = [];\n    safeList (o: any, k: any, d: any[] = undefined): any[] { return o[k]; }\n    safeDict (o: any, k: any, d: Dict = undefined): Dict { return o[k]; }\n    safeString (o: any, k: any, d: string = undefined): string { return o[k]; }\n    safeValue (o: any, k: any, d: any = undefined): any { return o[k]; }\n    keep (o: any): any { return o; }\n}\n';
        const from = dir === '' ? './base/Exchange.js' : '../base/Exchange.js';
        const venue = "import Exchange from '" + from + "';\nimport type { Dict, List } from '" + from + "';\nexport default class venue extends Exchange {\n" + body + '}\n';
        for (const [ rel, text ] of Object.entries({ 'ts/src/base/Exchange.ts': base, ['ts/src/' + dir + 'venue.ts']: venue })) {
            fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
            fs.writeFileSync(path.join(root, rel), text);
        }
        const t = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } });
        t.transpileRustByPath(path.join(root, 'ts/src/base/Exchange.ts'));
        const out = t.transpileRustByPath(path.join(root, 'ts/src/' + dir + 'venue.ts')).content;
        fs.rmSync(root, { recursive: true, force: true });
        return out;
    };
    test('a list-or-map endpoint answer splits by kind with no conversion call', () => {
        const out = emit("    m (response: any) {\n        const data = this.safeValue (response, 'data', {});\n        if (Array.isArray (data)) {\n            return this.keep (data);\n        } else {\n            const rows = this.safeList (data, 'rows', []);\n            return this.keep (rows);\n        }\n    }\n");
        expect(out).toContain('{ Value::Arr(__l) => (Some(__l), None), Value::Dict(__d) => (None, Some(__d)), _ => (None, None) });');
        expect(out).not.toContain('.into_opt_dict()');
    });
    const ALIAS = "    m (response: Dict, yes: boolean) {\n        const rawBids = this.safeList (response, 'bids', []);\n        const rawAsks = this.safeList (response, 'asks', []);\n        let source: List = rawAsks;\n        if (yes) {\n            source = rawBids;\n        }\n        let total = 0;\n        for (let i = 0; i < source.length; i++) {\n            total += 1;\n        }\n        return total + rawBids.length + rawAsks.length;\n    }\n";
    test('an alias of a local that stays boxed is not given a handle copy', () => {
        const out = emit(ALIAS);
        expect(out).toMatch(/let mut rawAsks: Value = /);
        expect(out).not.toContain('std::sync::Arc::clone(&raw');
    });
    test('a copy of a local declared as a list shares its handle', () => {
        const own: any = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } }).rustTranspiler;
        const source = { kind: SyntaxKind.Identifier, text: 'rows' };
        const declaration = { kind: SyntaxKind.VariableDeclaration, name: { kind: SyntaxKind.Identifier, text: 'rows' } };
        own.rustDeclarationOfIdentifier = () => declaration;
        const boxed = LIST + 'Value::from(&rows).into_list()';
        expect(own.rustNativeListTake(source, boxed)).toBe(boxed);
        own.rustPrintedListKind.set(declaration, 'opt');
        expect(own.rustNativeListTake(source, boxed)).toBe(boxed);
        own.rustPrintedListKind.set(declaration, 'list');
        expect(own.rustNativeListTake(source, boxed)).toBe(LIST + 'std::sync::Arc::clone(&rows)');
        expect(own.rustNativeListTake(source, '            row = Value::from(&rows).into_list()')).toBe('            row = std::sync::Arc::clone(&rows)');
    });
});
