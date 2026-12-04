import { Transpiler } from '../src/transpiler';

describe('H143-R04: Rust Display/ToString key and error lowering (no runtime::stringify_param)', () => {
    const transpiler = new Transpiler({});

    test('dynamic dict insert uses ToString (.to_string()) instead of runtime::stringify_param', () => {
        const ts = 'function f(k: string, v: any) {\n    const result: { [key: string]: any } = {};\n    result[k] = v;\n    return result;\n}';
        const output = transpiler.transpileRust(ts).content;
        expect(output).toContain('result.insert(k.to_string(), v);');
        expect(output).not.toContain('stringify_param');
    });

    test('computed expression dict insert key wraps expression in (.to_string()) without stringify_param', () => {
        const ts = 'function f(values: any[]) {\n    const result: { [key: string]: any } = {};\n    for (let i = 0; i < values.length; i++) {\n        const value = values[i];\n        result[value["id"]] = value;\n    }\n    return result;\n}';
        const output = transpiler.transpileRust(ts).content;
        expect(output).toContain('result.insert((crate::value::get_value_k(&value, "id")).to_string(), value.clone());');
        expect(output).not.toContain('stringify_param');
    });

    test('dynamic error constructor uses Display .to_string() instead of runtime::stringify_param', () => {
        const ts = 'function f(table: any, k: any, msg: any) {\n    throw new table[k] (msg);\n}';
        const output = transpiler.transpileRust(ts).content;
        expect(output).toContain('crate::exchange_errors::create_error(&(get_value(&table, &k)).to_string(), (msg).to_string())');
        expect(output).not.toContain('stringify_param');
    });

    test('negative: string literal dict key keeps literal .into() / .to_string() and never calls stringify_param', () => {
        const ts = 'function f(v: any) {\n    const result: { [key: string]: any } = {};\n    result["symbol"] = v;\n    return result;\n}';
        const output = transpiler.transpileRust(ts).content;
        expect(output).toContain('result.insert("symbol".into(), v);');
        expect(output).not.toContain('stringify_param');
    });
});
