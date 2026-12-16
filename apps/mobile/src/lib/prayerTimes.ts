/**
 * Namaz vakitleri: il merkezine göre cihazda hesaplanır (Diyanet açıları ve temkin süreleri).
 * apps/web/lib/prayer-times.ts ile aynıdır. İlçe ve yükselti farkı yüzünden birkaç dakika oynayabilir.
 */
const CITIES: Record<string, [number, number]> = {
  adana: [37.0, 35.32], adıyaman: [37.76, 38.28], afyonkarahisar: [38.76, 30.54], ağrı: [39.72, 43.05], aksaray: [38.37, 34.03],
  amasya: [40.65, 35.83], ankara: [39.93, 32.86], antalya: [36.89, 30.71], ardahan: [41.11, 42.7], artvin: [41.18, 41.82],
  aydın: [37.85, 27.85], balıkesir: [39.65, 27.88], bartın: [41.64, 32.34], batman: [37.88, 41.13], bayburt: [40.26, 40.22],
  bilecik: [40.14, 29.98], bingöl: [38.88, 40.5], bitlis: [38.4, 42.11], bolu: [40.74, 31.61], burdur: [37.72, 30.29],
  bursa: [40.19, 29.06], çanakkale: [40.15, 26.41], çankırı: [40.6, 33.62], çorum: [40.55, 34.95], denizli: [37.78, 29.09],
  diyarbakır: [37.91, 40.24], düzce: [40.84, 31.16], edirne: [41.68, 26.56], elazığ: [38.67, 39.22], erzincan: [39.75, 39.49],
  erzurum: [39.9, 41.27], eskişehir: [39.78, 30.52], gaziantep: [37.07, 37.38], giresun: [40.91, 38.39], gümüşhane: [40.46, 39.48],
  hakkari: [37.58, 43.74], hatay: [36.2, 36.16], ığdır: [39.92, 44.05], isparta: [37.76, 30.55], istanbul: [41.01, 28.98],
  izmir: [38.42, 27.14], kahramanmaraş: [37.58, 36.93], karabük: [41.2, 32.62], karaman: [37.18, 33.22], kars: [40.6, 43.1],
  kastamonu: [41.38, 33.78], kayseri: [38.73, 35.48], kırıkkale: [39.85, 33.51], kırklareli: [41.74, 27.22], kırşehir: [39.15, 34.17],
  kilis: [36.72, 37.12], kocaeli: [40.77, 29.92], konya: [37.87, 32.48], kütahya: [39.42, 29.98], malatya: [38.35, 38.32],
  manisa: [38.61, 27.43], mardin: [37.31, 40.74], mersin: [36.8, 34.63], muğla: [37.22, 28.36], muş: [38.73, 41.49],
  nevşehir: [38.62, 34.71], niğde: [37.97, 34.68], ordu: [40.98, 37.88], osmaniye: [37.07, 36.25], rize: [41.02, 40.52],
  sakarya: [40.77, 30.4], samsun: [41.29, 36.33], siirt: [37.93, 41.95], sinop: [42.03, 35.15], sivas: [39.75, 37.02],
  şanlıurfa: [37.16, 38.8], şırnak: [37.52, 42.46], tekirdağ: [40.98, 27.51], tokat: [40.31, 36.55], trabzon: [41.0, 39.72],
  tunceli: [39.11, 39.55], uşak: [38.68, 29.41], van: [38.49, 43.38], yalova: [40.65, 29.27], yozgat: [39.82, 34.81],
  zonguldak: [41.46, 31.8],
};

const rad = Math.PI / 180;
const sin = (d: number) => Math.sin(d * rad);
const cos = (d: number) => Math.cos(d * rad);
const TZ = 3; // Türkiye saati

/** [ad, "SS:DD"] listesi; il tanınmazsa null. */
export function prayerTimes(city: string, now = new Date()): [string, string][] | null {
  const place = CITIES[(city || '').trim().toLocaleLowerCase('tr-TR')];
  if (!place) return null;
  const [lat, lng] = place;
  const day = new Date(now.getTime() + TZ * 3_600_000);
  const noonUtc = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 12 - TZ);
  const d = noonUtc / 86_400_000 + 2440587.5 - 2451545;
  const g = 357.529 + 0.98560028 * d;
  const q = 280.459 + 0.98564736 * d;
  const L = q + 1.915 * sin(g) + 0.02 * sin(2 * g);
  const e = 23.439 - 0.00000036 * d;
  const decl = Math.asin(sin(e) * sin(L)) / rad;
  const ra = Math.atan2(cos(e) * sin(L), cos(L)) / rad / 15;
  let eqt = (q / 15 - ra) % 24;
  if (eqt > 12) eqt -= 24;
  if (eqt < -12) eqt += 24;
  const noon = 12 + TZ - lng / 15 - eqt;
  /** Güneşin `alt` yüksekliğinde olduğu anın öğleye saat uzaklığı. */
  const arc = (alt: number) => Math.acos((sin(alt) - sin(lat) * sin(decl)) / (cos(lat) * cos(decl))) / rad / 15;
  const asrAlt = Math.atan(1 / (1 + Math.tan(Math.abs(lat - decl) * rad))) / rad;
  const min = (h: number, add = 0) => {
    const t = Math.round(h * 60 + add);
    return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  };
  return [
    ['İmsak', min(noon - arc(-18))], ['Güneş', min(noon - arc(-0.833), -7)], ['Öğle', min(noon, 5)],
    ['İkindi', min(noon + arc(asrAlt), 4)], ['Akşam', min(noon + arc(-0.833), 7)], ['Yatsı', min(noon + arc(-17))],
  ];
}
