import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

// A list local read off a row of a declared list of lists, or off a fixed slot of an awaited `Promise.all` answer, matches the element in place.
describe('rust list local taken from a proven row or promise slot', () => {
    const make = (row: boolean, slot: boolean) => {
        const own: any = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } }).rustTranspiler;
        own.rustListOfListsRow = () => row;
        own.rustPromiseAllAnswerSlot = () => slot;
        return (text: string) => own.rustNativeListTake({}, text);
    };
    const plain: any = new Transpiler({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } }).rustTranspiler;
    const LIST = '            let pair: crate::value::List = ';
    const ROW = 'rows.as_array().map(Vec::as_slice).unwrap_or_default().get(i as usize)';
    const SLOT = 'promises.get(1)';
    const TAIL = '.cloned().unwrap_or(Value::Null).into_list()';

    test('a row of a declared list of lists is matched in place', () => {
        expect(make(true, false)(LIST + ROW + TAIL)).toBe(LIST + '(if let Some(Value::Arr(__l)) = ' + ROW + ' { std::sync::Arc::clone(__l) } else { Default::default() })');
    });
    test('a fixed slot of an awaited Promise.all answer is matched in place', () => {
        expect(make(false, true)(LIST + SLOT + TAIL)).toBe(LIST + '(if let Some(Value::Arr(__l)) = ' + SLOT + ' { std::sync::Arc::clone(__l) } else { Default::default() })');
    });
    test('an unproven row or slot keeps the conversion', () => {
        expect(make(false, false)(LIST + ROW + TAIL)).toBe(LIST + ROW + TAIL);
        expect(make(false, false)(LIST + SLOT + TAIL)).toBe(LIST + SLOT + TAIL);
        // the proofs do not cross: a row proof never admits a slot read, nor the reverse
        expect(make(true, false)(LIST + SLOT + TAIL)).toBe(LIST + SLOT + TAIL);
        expect(make(false, true)(LIST + ROW + TAIL)).toBe(LIST + ROW + TAIL);
    });
    test('a call result, a keyed read and a non-list target are untouched', () => {
        const take = make(true, true);
        for (const rhs of [ 'self.fetch_rows(&[params]).await', 'self.safe_list_k(&row, "k", &[])', 'rows.as_array().map(Vec::as_slice).unwrap_or_default().get(0).cloned().unwrap_or(Value::Null)', 'promises.get(i as usize).cloned().unwrap_or(Value::Null).clone()' ]) {
            expect(take(LIST + rhs + '.into_list()')).toBe(LIST + rhs + '.into_list()');
        }
        const dict = '            let pair: crate::value::Dict = ' + ROW + '.cloned().unwrap_or(Value::Null).into_dict()';
        expect(take(dict)).toBe(dict);
    });
    test('the proofs reject a missing node and a node of the wrong kind', () => {
        for (const node of [ undefined, {}, { kind: 0 } ]) {
            expect(plain.rustListOfListsRow(node)).toBe(false);
            expect(plain.rustPromiseAllAnswerSlot(node)).toBe(false);
        }
    });
});
