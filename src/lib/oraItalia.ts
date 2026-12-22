/**
 * DATE E ORARI SEMPRE IN ORA ITALIANA.
 *
 * Il server (Vercel) gira in UTC: usando `format()` di date-fns lì, una guida alle
 * 21:15 italiane veniva scritta "20:15" nelle notifiche e nelle mail, e un impegno
 * a mezzanotte poteva perfino cambiare giorno.
 *
 * Qui si formatta con `Intl.DateTimeFormat` fissando `timeZone: 'Europe/Rome'`:
 * l'ora mostrata è sempre quella del muro di casa, con l'ora legale gestita da solo
 * (CET/CEST) senza tabelle da mantenere.
 *
 * Da usare in tutto il codice lato server che mostra un ISTANTE (timestamp).
 * Le date pure ('YYYY-MM-DD') si possono formattare normalmente: non hanno orario.
 */
const TZ = 'Europe/Rome';

function pezzo(data: Date, opzioni: Intl.DateTimeFormatOptions): string {
  // it-IT aggiunge il punto alle abbreviazioni ("mar.", "nov."): si toglie
  return new Intl.DateTimeFormat('it-IT', { timeZone: TZ, ...opzioni })
    .format(data)
    .replace(/\./g, '')
    .trim();
}

function istante(valore: string | Date | null | undefined): Date | null {
  if (!valore) return null;
  const data = valore instanceof Date ? valore : new Date(valore);
  return Number.isNaN(data.getTime()) ? null : data;
}

/** "21:15" (ora italiana) */
export function oraItalia(valore: string | Date | null | undefined): string {
  const data = istante(valore);
  if (!data) return '';
  return pezzo(data, { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** "mar 17 nov alle 21:15" (ora italiana) */
export function dataOraBreveItalia(valore: string | Date | null | undefined): string {
  const data = istante(valore);
  if (!data) return '';
  const giorno = pezzo(data, { weekday: 'short' });
  const mese = pezzo(data, { day: 'numeric', month: 'short' });
  return `${giorno} ${mese} alle ${oraItalia(data)}`;
}

/** "martedì 17 novembre alle 21:15" (ora italiana) */
export function dataOraLungaItalia(valore: string | Date | null | undefined): string {
  const data = istante(valore);
  if (!data) return '';
  const giorno = pezzo(data, { weekday: 'long' });
  const mese = pezzo(data, { day: 'numeric', month: 'long' });
  return `${giorno} ${mese} alle ${oraItalia(data)}`;
}

/** "17 novembre" (ora italiana) */
export function dataLungaItalia(valore: string | Date | null | undefined): string {
  const data = istante(valore);
  if (!data) return '';
  return pezzo(data, { day: 'numeric', month: 'long' });
}

/** "17 nov" (ora italiana) */
export function dataBreveItalia(valore: string | Date | null | undefined): string {
  const data = istante(valore);
  if (!data) return '';
  return pezzo(data, { day: 'numeric', month: 'short' });
}

/**
 * "2026-11-17" — la DATA del calendario italiano.
 * Serve dove prima si faceva `timestamp.split('T')[0]`: quello prende la data UTC,
 * quindi una guida alle 00:30 italiane del 18 risultava del 17.
 */
export function dataItaliaISO(valore: string | Date | null | undefined): string {
  const data = istante(valore);
  if (!data) return '';
  const parti = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(data);
  return parti; // en-CA produce già YYYY-MM-DD
}

/** "17/11/2026" (data italiana) */
export function dataItaliaNumerica(valore: string | Date | null | undefined): string {
  const data = istante(valore);
  if (!data) return '';
  return new Intl.DateTimeFormat('it-IT', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(data);
}

/** "17/11" (giorno e mese, ora italiana) */
export function giornoMeseItalia(valore: string | Date | null | undefined): string {
  const data = istante(valore);
  if (!data) return '';
  return new Intl.DateTimeFormat('it-IT', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit'
  }).format(data);
}

/** Offset di Roma (in minuti) in un dato istante: +60 d'inverno, +120 d'estate. */
function offsetRomaMinuti(istanteMs: number): number {
  const nome = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    timeZoneName: 'shortOffset'
  })
    .formatToParts(new Date(istanteMs))
    .find((p) => p.type === 'timeZoneName')?.value || 'GMT+1'; // es. "GMT+1", "GMT+2"

  const m = nome.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!m) return 60;
  const segno = m[1] === '-' ? -1 : 1;
  return segno * (Number(m[2] || 0) * 60 + Number(m[3] || 0));
}

/**
 * MOMENTO IN CUI PARTE IL PROMEMORIA DI UNA GUIDA.
 *
 * Regola scelta dall'autoscuola: il promemoria parte il GIORNO PRIMA della guida
 * alle **07:00** (ora italiana), così il cliente lo legge quando si sveglia e non
 * viene disturbato di notte.
 *
 * Restituisce i millisecondi UTC di quel momento, oppure `null` se la data non è
 * valida. Esempi: guida mar 15/12 alle 09:00 → lun 14/12 alle 07:00;
 * guida mar 15/12 alle 00:30 → lun 14/12 alle 07:00 (il giorno prima è sempre
 * quello di calendario italiano).
 */
export function momentoPromemoriaGuida(inizio: string | Date | null | undefined): number | null {
  const data = istante(inizio);
  if (!data) return null;

  // Giorno italiano della guida ("yyyy-MM-dd")
  const giornoGuida = dataItaliaISO(data);
  if (!giornoGuida) return null;

  const [anno, mese, giorno] = giornoGuida.split('-').map(Number);
  if ([anno, mese, giorno].some((n) => Number.isNaN(n))) return null;

  // Giorno precedente (calendario, senza fuso: qui sono solo numeri di data)
  const ieri = new Date(Date.UTC(anno, mese - 1, giorno));
  ieri.setUTCDate(ieri.getUTCDate() - 1);
  const giornoPrecedente = ieri.toISOString().slice(0, 10);

  return istanteOraItaliana(giornoPrecedente, '07:00');
}

/**
 * Prossime 07:00 italiane: oggi se non sono ancora passate, altrimenti domani.
 * Serve a non spedire promemoria di notte quando il momento giusto è già passato.
 */
export function prossimoMattinoItalia(adesso: number = Date.now()): number {
  const oggi = dataItaliaISO(new Date(adesso));
  const [anno, mese, giorno] = oggi.split('-').map(Number);
  const oggiAlle7 = istanteOraItaliana(oggi, '07:00') ?? adesso;

  if (oggiAlle7 > adesso + 60 * 1000) return oggiAlle7;

  const domani = new Date(Date.UTC(anno, mese - 1, giorno));
  domani.setUTCDate(domani.getUTCDate() + 1);
  return istanteOraItaliana(domani.toISOString().slice(0, 10), '07:00') ?? adesso;
}

/**
 * Istante UTC di un orario ITALIANO scritto come data + ora.
 *
 * Serve per le sedute d'esame, che salvano `data` ('2026-11-25') e `ora_inizio`
 * ('08:30') come ora del muro: `new Date('2026-11-25T08:30')` sul server (UTC)
 * sbaglierebbe di una o due ore. Qui si converte tenendo conto dell'ora legale.
 */
export function istanteOraItaliana(
  dataISO: string | null | undefined,
  ora: string | null | undefined
): number | null {
  if (!dataISO) return null;
  const [anno, mese, giorno] = dataISO.slice(0, 10).split('-').map(Number);
  const [hh, mm] = String(ora || '00:00').slice(0, 5).split(':').map(Number);
  if ([anno, mese, giorno, hh, mm].some((n) => Number.isNaN(n))) return null;

  const comeSeFosseUTC = Date.UTC(anno, mese - 1, giorno, hh, mm);
  // prima stima, poi correzione con l'offset reale di quell'istante
  const primaStima = comeSeFosseUTC - offsetRomaMinuti(comeSeFosseUTC) * 60000;
  return comeSeFosseUtC(primaStima);

  function comeSeFosseUtC(stima: number): number {
    return comeSeFosseUTC - offsetRomaMinuti(stima) * 60000;
  }
}
