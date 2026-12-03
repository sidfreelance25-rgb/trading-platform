package simulator

// Frankfurter USD reference snapshot dated 2026-12-03, cross-checked with
// ExchangeRate-API's USD snapshot from 2026-12-03 00:02:31 UTC.
// https://api.frankfurter.dev/v2/rates?base=USD&quotes=ARS,AUD,BDT,BRL,CAD,CHF,COP,DZD,EGP,EUR,GBP,IDR,INR,JPY,MXN,NGN,NZD,PHP,PKR,ZAR
// https://open.er-api.com/v6/latest/USD
// Cross rates are USD-to-quote divided by USD-to-base. Values are in the
// simulator's existing 100,000 integer units per quote currency unit.
var otcReference = map[string]int64{
	"EURUSD-OTC": 108_680,
	"GBPUSD-OTC": 130_268,
	"USDJPY-OTC": 16_086_000,
	"AUDUSD-OTC": 66_322,
	"USDCAD-OTC": 142_540,
	"USDCHF-OTC": 84_784,
	"NZDUSD-OTC": 54_259,
	"EURJPY-OTC": 17_482_312,
	"EURGBP-OTC": 83_428,
	"AUDCAD-OTC": 94_535,
	"AUDCHF-OTC": 56_230,
	"AUDJPY-OTC": 10_668_524,
	"AUDNZD-OTC": 122_231,
	"CADCHF-OTC": 59_481,
	"CADJPY-OTC": 11_285_253,
	"CHFJPY-OTC": 18_972_919,
	"EURAUD-OTC": 163_868,
	"EURCAD-OTC": 154_913,
	"EURCHF-OTC": 92_144,
	"EURNZD-OTC": 200_298,
	"GBPAUD-OTC": 196_418,
	"GBPCAD-OTC": 185_684,
	"GBPCHF-OTC": 110_446,
	"GBPJPY-OTC": 20_954_862,
	"GBPNZD-OTC": 240_083,
	"NZDCAD-OTC": 77_341,
	"NZDCHF-OTC": 46_003,
	"NZDJPY-OTC": 8_728_161,
	"USDARS-OTC": 161_732_000,
	"USDBDT-OTC": 12_519_000,
	"USDBRL-OTC": 558_480,
	"USDCOP-OTC": 346_790_000,
	"USDDZD-OTC": 13_789_000,
	"USDEGP-OTC": 5_405_400,
	"USDIDR-OTC": 1_839_400_000,
	"USDINR-OTC": 9_276_000,
	"USDMXN-OTC": 1_960_960,
	"USDNGN-OTC": 137_467_000,
	"USDPHP-OTC": 6_389_000,
	"USDPKR-OTC": 27_690_000,
	"USDZAR-OTC": 1_736_040,
}
