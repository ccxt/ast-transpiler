import { SyntaxKind } from 'typescript/ast';
import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

// `const row = rows[i]` on a list local with a counter index takes the element list in place; anything unproven keeps the boxed conversion.
describe('rust list element of a list local read with a counter index', () => {
    const LIST = '                    let mut rawDelta: crate::value::List = ';
    const boxed = LIST + 'crate::value::KeyRead::read(&&deltas, &Value::Int(i)).into_list()';
    const native = LIST + '(if let Some(Value::Arr(__l)) = deltas.get(i as usize) { std::sync::Arc::clone(__l) } else { Default::default() })';
    const make = (kind: 'list' | 'opt' | undefined, counter = true, keyName = 'i') => {
        const own: any = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } }).rustTranspiler;
        const recv = { kind: SyntaxKind.Identifier, text: 'deltas' };
        const key = { kind: SyntaxKind.Identifier, text: keyName };
        const source = { kind: SyntaxKind.ElementAccessExpression, expression: recv, argumentExpression: key };
        const declaration = { kind: SyntaxKind.VariableDeclaration, name: { kind: SyntaxKind.Identifier, text: 'deltas' } };
        own.rustSkipWrappers = (n: any) => n;
        own.rustDeclarationOfIdentifier = () => declaration;
        own.rustI64CounterOf = () => (counter ? {} : undefined);
        if (kind !== undefined) own.rustPrintedListKind.set(declaration, kind);
        return { own, source };
    };

    test('an element of a list local is matched in place', () => {
        const { own, source } = make('list');
        expect(own.rustNativeListTake(source, boxed)).toBe(native);
    });
    test('a receiver with no proven list declaration keeps the conversion', () => {
        const { own, source } = make(undefined);
        expect(own.rustNativeListTake(source, boxed)).toBe(boxed);
    });
    test('an optional list receiver keeps the conversion', () => {
        const { own, source } = make('opt');
        expect(own.rustNativeListTake(source, boxed)).toBe(boxed);
    });
    test('a key that is not a counter, or another name than the printed one, keeps the conversion', () => {
        const plain = make('list', false);
        expect(plain.own.rustNativeListTake(plain.source, boxed)).toBe(boxed);
        const other = make('list', true, 'j');
        expect(other.own.rustNativeListTake(other.source, boxed)).toBe(boxed);
    });
    test('a source that is not an element read, a text key and a map target keep the conversion', () => {
        const { own, source } = make('list');
        expect(own.rustNativeListTake({ kind: SyntaxKind.Identifier, text: 'deltas' }, boxed)).toBe(boxed);
        expect(own.rustNativeListTake(undefined, boxed)).toBe(boxed);
        const text = LIST + 'crate::value::KeyRead::read(&&deltas, &Value::from(k)).into_list()';
        expect(own.rustNativeListTake(source, text)).toBe(text);
        const dict = '        let mut row: crate::value::Dict = crate::value::KeyRead::read(&&deltas, &Value::Int(i)).into_dict()';
        expect(own.rustNativeListTake(source, dict)).toBe(dict);
    });
});
