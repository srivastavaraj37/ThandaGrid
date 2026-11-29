import { CITIES, type CityName, runCity } from "../lib/sim/room";
for (const c of Object.keys(CITIES) as CityName[]) {
  const a = runCity(c, "base", { fixed: { set: 24, fan: false } });
  const b = runCity(c, "base", { fixed: { set: 28, fan: true } });
  const s20 = runCity(c, "base", { baseSet: 20 }), s24 = runCity(c, "base", { baseSet: 24 }), tg = runCity(c, "tg"), big = runCity(c, "tg", { qMaxScale: 4/3 });
  console.log(c, "24nofan", a.kwh.toFixed(0), "28fan", b.kwh.toFixed(0), "saving", (100*(1-b.kwh/a.kwh)).toFixed(1)+"%", "| base20", s20.kwh.toFixed(0), "base24", s24.kwh.toFixed(0), "tg", tg.kwh.toFixed(0), "tg2ton", big.kwh.toFixed(0), "unc tg", tg.uncHours.toFixed(1), "unc28fan", b.uncHours.toFixed(1));
}
