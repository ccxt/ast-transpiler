import { Transpiler } from '../src/transpiler';

describe('H70 Rust native writes replacing add_element_to_object', () => {
    const transpiler = new Transpiler();

    test('orderbooks[symbol] entry with : Dict annotation uses set_book_meta for all string keys', () => {
        const ts = `
        type Dict = { [key: string]: any };
        class Venue {
            orderbooks: Dict = {};
            handleBook (symbol: string, timestamp: number, maxTs: string) {
                const orderbook: Dict = this.orderbooks[symbol];
                orderbook['symbol'] = symbol;
                orderbook['timestamp'] = timestamp;
                orderbook['maxTimestamp'] = maxTs;
            }
        }
        `;
        const out = transpiler.transpileRust(ts).content;
        expect(out).toContain('orderbook.set_book_meta("symbol",');
        expect(out).toContain('orderbook.set_book_meta("timestamp",');
        expect(out).toContain('orderbook.set_book_meta("maxTimestamp",');
        expect(out).not.toContain('add_element_to_object');
    });

    test('const order: Dict = dictArr[0] and super.setMarkets use native Dict insert', () => {
        const ts = `
        type Dict = { [key: string]: any };
        class Base {
            setMarkets (m: any, c: any): Dict { return {}; }
        }
        class Venue extends Base {
            makeRequests (): Dict[] { return []; }
            build (aliased: any, currencies: any, key: string): Dict {
                const orderRequests: Dict[] = this.makeRequests ();
                const order: Dict = orderRequests[0];
                order['nonce'] = 1;
                const stored: Dict = super.setMarkets (aliased, currencies);
                stored[key] = order;
                return stored;
            }
        }
        `;
        const out = transpiler.transpileRust(ts).content;
        expect(out).toContain('if let Value::Dict(__d) = &mut order { std::sync::Arc::make_mut(__d).insert("nonce".into(),');
        expect(out).toContain('if let Value::Dict(__d) = &mut stored { std::sync::Arc::make_mut(__d).insert(');
        expect(out).not.toContain('add_element_to_object');
    });

    test('tuple-destructured Dict cursor uses native Dict insert', () => {
        const ts = `
        type Dict = { [key: string]: any };
        class Venue {
            step (p: Dict): [string, Dict] { return ['a', p]; }
            run (params: Dict) {
                const [ a, paramsUta ] = this.step (params);
                let paramsCursor: Dict = paramsUta;
                const [ b, paramsNext ] = this.step (paramsCursor);
                paramsCursor = paramsNext;
                paramsCursor['uta'] = true;
            }
        }
        `;
        const out = transpiler.transpileRust(ts).content;
        expect(out).toContain('if let Value::Dict(__d) = &mut paramsCursor { std::sync::Arc::make_mut(__d).insert("uta".into(), Value::Bool(true)); }');
        expect(out).not.toContain('add_element_to_object');
    });
});
