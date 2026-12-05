import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

describe('H142-R04: Rust concrete Exchange crypto methods', () => {
    const transpiler = new Transpiler({});
    let tmpDir: string;

    beforeAll(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'h142r04-'));
        fs.mkdirSync(path.join(tmpDir, 'ts/src/base/functions'), { recursive: true });
        fs.mkdirSync(path.join(tmpDir, 'ts/src/test/base'), { recursive: true });
        fs.writeFileSync(
            path.join(tmpDir, 'ts/src/base/functions/totp.ts'),
            'export function totp (secret: string): string { return secret; }\n',
        );
        fs.writeFileSync(
            path.join(tmpDir, 'ts/src/base/functions/rsa.ts'),
            'export function rsa (request: string, secret: string, hash: any, padding: string = "pkcs1"): string { return request; }\n' +
            'export function jwt (request: any, secret: any, hash: any, isRSA = false, opts: any = {}): string { return ""; }\n',
        );
        fs.writeFileSync(
            path.join(tmpDir, 'ts/src/base/functions/crypto.ts'),
            'export function crc32 (str: string, signed = false): number { return 0; }\n' +
            'export function eddsa (request: any, secret: any, curve: any): string { return ""; }\n' +
            'export function ecdsa (request: any, secret: any, curve: any, prehash: any = null): any { return { r: "", s: "", v: 0 }; }\n',
        );
        fs.writeFileSync(
            path.join(tmpDir, 'ts/src/base/Exchange.ts'),
            'import { crc32 } from "./functions/crypto.js";\n' +
            'export default class Exchange {\n' +
            '    twofa: any = undefined;\n' +
            '    secret: any = "";\n' +
            '    crc32 = crc32;\n' +
            '    encode (s: any): Uint8Array { return new Uint8Array(); }\n' +
            '    base64ToBinary (s: any): Uint8Array { return new Uint8Array(); }\n' +
            '    hold (x: any): any { return x; }\n' +
            '}\n',
        );
        fs.writeFileSync(
            path.join(tmpDir, 'ts/src/venue.ts'),
            'import Exchange from "./base/Exchange.js";\n' +
            'import { totp } from "./base/functions/totp.js";\n' +
            'import { rsa, jwt } from "./base/functions/rsa.js";\n' +
            'import { eddsa, ecdsa } from "./base/functions/crypto.js";\n' +
            'export default class venue extends Exchange {\n' +
            '    auth2fa (): any {\n' +
            '        return totp (this.twofa);\n' +
            '    }\n' +
            '    signRsa (payload: string): string {\n' +
            '        return rsa (payload, this.secret, "sha256", "pss");\n' +
            '    }\n' +
            '    signEddsa (payload: string): string {\n' +
            '        return eddsa (this.encode (payload), this.secret, "ed25519");\n' +
            '    }\n' +
            '    signJwt (sub: string): string {\n' +
            '        const req = { "sub": sub };\n' +
            '        return jwt (req, this.encode (this.secret), "sha256", false, { "alg": "HS256" });\n' +
            '    }\n' +
            '    signEcdsa (hash: string, key: string): any {\n' +
            '        const sig = ecdsa (hash.slice (-64), key.slice (-64), "secp256k1", undefined);\n' +
            '        return sig["r"];\n' +
            '    }\n' +
            '    checkCrc (payload: string): any {\n' +
            '        const cs = this.crc32 (payload, true);\n' +
            '        return this.hold (cs);\n' +
            '    }\n' +
            '}\n',
        );
        fs.writeFileSync(
            path.join(tmpDir, 'ts/src/test/base/test.crypto.ts'),
            'import { crc32, ecdsa } from "../../base/functions/crypto.js";\n' +
            'import { rsa, jwt } from "../../base/functions/rsa.js";\n' +
            'function testCrypto () {\n' +
            '    const r = rsa ("hello", "pem", "sha256");\n' +
            '    const j = jwt ({ "a": "b" }, "sec", "sha256", true);\n' +
            '    const c = crc32 ("hello", true);\n' +
            '    const e = ecdsa ("1a", "2b", "secp256k1", "sha256");\n' +
            '    return [ r, j, c, e ];\n' +
            '}\n',
        );
    });

    afterAll(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('venue class emits typed self.<crypto>(...) methods with no free runtime calls', () => {
        const out = transpiler.transpileRustByPath(path.join(tmpDir, 'ts/src/venue.ts')).content;
        expect(out).toContain('Value::from(self.totp(self.twofa.as_str().unwrap_or("")))');
        expect(out).toContain('self.rsa(payload.as_str().unwrap_or(""), self.secret.as_str().unwrap_or(""), "sha256")');
        expect(out).toContain('self.eddsa(self.encode(payload), &self.secret, "ed25519")');
        expect(out).toContain('self.jwt(&req, self.encode(self.secret), "sha256", false, Some(&(');
        expect(out).toContain('let mut sig: crate::value::Dict = self.ecdsa(');
        expect(out).toContain('"secp256k1", None)');
        expect(out).toContain('let mut cs: i64 = self.crc32(');
        expect(out).toContain(', true)');
        expect(out).not.toMatch(/(?<![.\w])(?:totp|rsa|eddsa|jwt|ecdsa|crc32)\(/);
    });

    test('standalone base test emits typed exchange.<crypto>(...) methods', () => {
        const out = transpiler.transpileRustByPath(path.join(tmpDir, 'ts/src/test/base/test.crypto.ts')).content;
        expect(out).toContain('exchange.rsa("hello", "pem", "sha256")');
        expect(out).toContain('exchange.jwt(&(');
        expect(out).toContain('"sha256", true, None)');
        expect(out).toContain('Value::Int(exchange.crc32("hello", true))');
        expect(out).toContain('exchange.ecdsa("1a", "2b", "secp256k1", Some("sha256"))');
        expect(out).not.toMatch(/(?<![.\w])(?:rsa|jwt|crc32|ecdsa)\(/);
    });

    test('negative: local non-base functions named jwt / rsa are not rewritten to self/exchange methods', () => {
        const ts = 'function jwt (r: any, s: any, h: any): any { return r; }\n' +
            'function rsa (r: any, s: any, h: any): any { return r; }\n' +
            'function f (a: any, b: any, h: any) { return [ jwt (a, b, h), rsa (a, b, h) ]; }\n';
        const out = transpiler.transpileRust(ts).content;
        expect(out).not.toContain('self.jwt(');
        expect(out).not.toContain('exchange.jwt(');
        expect(out).not.toContain('self.rsa(');
        expect(out).not.toContain('exchange.rsa(');
    });
});
