import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler';

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

describe('H71 Go Add removal', () => {
    const transpiler = new Transpiler({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
    installCcxtGoLocalTypes(transpiler.goTranspiler);

    test('optional Str parameter consumed by this.inArray uses GetArgStringPtr', () => {
        const input =
        'type Str = string | undefined;\n' +
        'class Exchange {\n' +
        '    inArray (elem: any, array: any[]): boolean { return false; }\n' +
        '    check (code: Str = undefined): void {\n' +
        '        if (code !== undefined) {\n' +
        '            const list = [\'XRP\'];\n' +
        '            if (this.inArray (code, list)) {\n' +
        '                throw new Error (\'need tag for \' + code);\n' +
        '            }\n' +
        '        }\n' +
        '    }\n' +
        '}\n';
        const output = squash(transpiler.transpileGo(input).content);
        expect(output).toContain('var code *string = GetArgStringPtr(optionalArgs, 0, nil)');
    });

    test('annotated string local assigned to credential field and options map unboxes SafeString default', () => {
        const input =
        'class Exchange {\n' +
        '    token: string | undefined = undefined;\n' +
        '    options: any = {};\n' +
        '    safeString (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }\n' +
        '    auth (res: any): void {\n' +
        '        const accessToken: string = this.safeString (res, \'access_token\', \'\');\n' +
        '        this.token = accessToken;\n' +
        '        this.options[\'v2AccessToken\'] = accessToken;\n' +
        '    }\n' +
        '}\n';
        const output = squash(transpiler.transpileGo(input).content);
        expect(output).toContain('var accessToken string = *this.SafeString(res, "access_token", "")');
        expect(output).toContain('this.Token = accessToken');
    });

    test('nil-guarded *string local assigned to credential field or string local dereferences', () => {
        const input =
        'class Exchange {\n' +
        '    token: string | undefined = undefined;\n' +
        '    safeString (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }\n' +
        '    auth (res: any): string {\n' +
        '        const accessToken = this.safeString (res, \'access_token\');\n' +
        '        if (accessToken === undefined) {\n' +
        '            throw new Error (\'missing\');\n' +
        '        }\n' +
        '        this.token = accessToken;\n' +
        '        let out: string = \'\';\n' +
        '        const next = this.safeString (res, \'next\');\n' +
        '        if (next !== undefined) {\n' +
        '            out = next;\n' +
        '        }\n' +
        '        return out;\n' +
        '    }\n' +
        '}\n';
        const output = squash(transpiler.transpileGo(input).content);
        expect(output).toContain('var accessToken *string = this.SafeString(res, "access_token")');
        expect(output).toContain('this.Token = *accessToken');
        expect(output).toContain('var out string = ""');
        expect(output).toContain('out = *next');
    });
});
