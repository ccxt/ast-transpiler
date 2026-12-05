import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const CCXT_GO_CONFIG = {
    'parser': {
        'ELEMENT_ACCESS_WRAPPER_OPEN': 'GetValue(',
        'ELEMENT_ACCESS_WRAPPER_CLOSE': ')',
    },
    'classNameMap': {
        'binance': 'Binance',
    },
    'unifiedStringParams': {
        'getExceptionsByUrl': [ 0, 1 ],
    },
    'unifiedNullableStringParams': {
        'throwExactlyMatchedException': [ 1 ],
        'throwBroadlyMatchedException': [ 1 ],
        'findBroadlyMatchedKey': [ 1 ],
        'currency': [ 0 ],
        'safeCurrency': [ 0 ],
    },
    'provenReturnFamilies': [
        { 'names': [ 'GetExceptionsByUrl' ], 'type': 'map[string]func(...any) error', 'paramWrap': '', 'calls': [], 'receivers': 'Binance' },
    ],
};

function transpileGo (src: string, rel = 'ts/src/base/Exchange.ts') {
    const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h131g01-'));
    try {
        const file = path.join (tmp, rel);
        fs.mkdirSync (path.dirname (file), { recursive: true });
        fs.writeFileSync (file, src);
        const t = new Transpiler ({ 'verbose': false, 'go': CCXT_GO_CONFIG });
        installCcxtGoHooks (t.goTranspiler);
        return t.transpileGoByPath (file).content;
    } finally {
        fs.rmSync (tmp, { recursive: true, force: true });
    }
}

describe ('H131-G01 Go ThrowDynamicException and CurrencyTyped native emission', () => {
    test ('positive: ThrowExactlyMatchedException / ThrowBroadlyMatchedException use typed map[string]func(...any) error and panic directly', () => {
        const src = `
        type Dict = { [key: string]: any };
        type Str = string | undefined;
        declare class BadRequest extends Error {}
        class BaseExchange {
            exceptions: Dict = {};
            throwExactlyMatchedException (exact: Dict, string: Str, message: Str) {
                if (string === undefined) {
                    return;
                }
                if (string in exact) {
                    throw new exact[string] (message);
                }
            }
            throwBroadlyMatchedException (broad: Dict, string: Str, message: Str) {
                const broadKey = this.findBroadlyMatchedKey (broad, string);
                if (broadKey !== undefined) {
                    throw new broad[broadKey] (message);
                }
            }
            findBroadlyMatchedKey (broad: Dict, errorString: Str): Str {
                const keys = Object.keys (broad);
                for (let i = 0; i < keys.length; i++) {
                    const key = keys[i];
                    if (errorString !== undefined) {
                        if (errorString.indexOf (key) >= 0) {
                            return key;
                        }
                    }
                }
                return undefined;
            }
            caller (code: Str, msg: Str) {
                this.throwExactlyMatchedException (this.exceptions['exact'], code, msg);
                this.throwExactlyMatchedException (this.exceptions, code, msg);
                this.throwExactlyMatchedException ({
                    '10001': BadRequest,
                }, code, msg);
                this.throwBroadlyMatchedException (this.exceptions['broad'], code, msg);
                const b = this.exceptions['ws']['broad'];
                this.throwBroadlyMatchedException (b, code, msg);
            }
        }
        `;
        const out = transpileGo (src);
        expect (out).toContain ('ThrowExactlyMatchedException(exact map[string]func(...any) error, string *string, message any)');
        expect (out).toContain ('ThrowBroadlyMatchedException(broad map[string]func(...any) error, string *string, message any)');
        expect (out).toContain ('FindBroadlyMatchedKey(broad map[string]func(...any) error, errorString *string) *string');
        expect (out).toContain ('panic(exact[*string](message))');
        expect (out).toContain ('panic(broad[*broadKey](message))');
        expect (out).toContain ('this.ThrowExactlyMatchedException(this.ExceptionsFlat, code, msg)');
        expect (out).toContain ('this.ThrowExactlyMatchedException(map[string]func(...any) error{');
        expect (out).toContain ('var b map[string]func(...any) error = this.ExceptionsWsBroad');
        expect (out).not.toContain ('throwDynamicException');
        expect (out).not.toContain ('ThrowDynamicException');
    });

    test ('positive: Binance.getExceptionsByUrl emits typed ExceptionsBySection reads and map[string]func(...any) error return', () => {
        const src = `
        type Dict = { [key: string]: any };
        type Str = string | undefined;
        class Exchange {
            exceptions: Dict = {};
            safeDict (o: any, k: any, d?: any): any { return d; }
        }
        class binance extends Exchange {
            getExceptionsByUrl (url: string, exactOrBroad: string): Dict {
                let marketType: Str = undefined;
                if (url.startsWith ('https://api.binance.com/')) {
                    marketType = 'spot';
                }
                if (marketType !== undefined) {
                    const exceptionsForMarketType = this.safeDict (this.exceptions, marketType, {});
                    return this.safeDict (exceptionsForMarketType, exactOrBroad, {});
                }
                return {};
            }
        }
        `;
        const out = transpileGo (src, 'ts/src/binance.ts');
        expect (out).toContain ('func (this *Binance) GetExceptionsByUrl(url string, exactOrBroad string) map[string]func(...any) error');
        expect (out).toContain ('exceptionsForMarketType map[string]map[string]func(...any) error = this.ExceptionsBySection[*marketType]');
        expect (out).toContain ('var res map[string]func(...any) error = exceptionsForMarketType[exactOrBroad]');
        expect (out).toContain ('return map[string]func(...any) error{}');
    });

    test ('positive: Currency and SafeCurrency use typed CurrenciesMap / CurrenciesByIdMap and GetArgMap, and writes refresh views', () => {
        const src = `
        type Dict = { [key: string]: any };
        type Str = string | undefined;
        type Currency = Dict | undefined;
        type CurrencyInterface = Dict;
        class BaseExchange {
            id: string = 'x';
            currencies: Dict = {};
            currencies_by_id: Dict = {};
            commonCurrencyCode (code: Str): Str { return code; }
            safeCurrencyStructure (c: Dict): Dict { return c; }
            safeCurrency (currencyId: Str = undefined, currency: Currency = undefined): CurrencyInterface {
                if ((currencyId === undefined) && (currency !== undefined)) {
                    return currency;
                }
                if ((currencyId !== undefined) && (this.currencies_by_id !== undefined) && (currencyId in this.currencies_by_id)) {
                    if (this.currencies_by_id[currencyId] !== undefined) {
                        return this.currencies_by_id[currencyId];
                    }
                }
                let code = currencyId;
                if (currencyId !== undefined) {
                    const upperId = currencyId.toUpperCase ();
                    code = this.commonCurrencyCode (upperId);
                }
                return this.safeCurrencyStructure ({
                    'id': currencyId,
                    'code': code,
                    'precision': undefined,
                });
            }
            currency (code: Str): CurrencyInterface {
                if (code === undefined) {
                    throw new Error ('missing');
                }
                const keys = Object.keys (this.currencies);
                if (keys.length === 0) {
                    throw new Error ('empty');
                }
                const currencies = this.currencies;
                const currenciesById = this.currencies_by_id;
                if (code in currencies) {
                    return currencies[code];
                } else if ((currenciesById !== undefined) && (code in currenciesById)) {
                    return currenciesById[code];
                }
                throw new Error ('not found');
            }
            reset () {
                this.currencies = {};
                this.currencies_by_id = undefined;
            }
        }
        `;
        const out = transpileGo (src);
        expect (out).toContain ('var currency map[string]any = GetArgMap(optionalArgs, 1, nil)');
        expect (out).toContain ('return currency');
        expect (out).toContain ('this.CurrenciesByIdMap != nil');
        expect (out).toContain ('if this.CurrenciesByIdMap[*currencyId] != nil');
        expect (out).toContain ('return this.CurrenciesByIdMap[*currencyId]');
        expect (out).toContain ('var currencies map[string]map[string]any = this.CurrenciesMap');
        expect (out).toContain ('var currenciesById map[string]map[string]any = this.CurrenciesByIdMap');
        expect (out).toContain ('return currencies[*code]');
        expect (out).toContain ('return currenciesById[*code]');
        expect (out).toContain ('this.Currencies = map[string]any{}\n\tthis.RefreshCurrenciesViews()');
        expect (out).toContain ('this.Currencies_by_id = nil\n\tthis.RefreshCurrenciesViews()');
        expect (out).not.toContain ('CurrencyTyped');
        expect (out).not.toContain ('IsEqual');
    });

    test ('negative: unrelated reads of this.exceptions and this.currencies outside currency/safeCurrency keep map[string]any fields', () => {
        const src = `
        type Dict = { [key: string]: any };
        class Exchange {
            exceptions: Dict = {};
            currencies: Dict = {};
            other (d: Dict) {
                const e = this.exceptions;
                const c = this.currencies;
                return [ e, c, d ];
            }
        }
        `;
        const out = transpileGo (src, 'ts/src/other.ts');
        expect (out).not.toContain ('this.ExceptionsFlat');
        expect (out).not.toContain ('this.CurrenciesMap');
        expect (out).not.toContain ('RefreshCurrenciesViews');
    });
});
