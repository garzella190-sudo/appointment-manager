/**
 * Aiutanti per gli errori di "versione vecchia" dell'app.
 *
 * Quello che l'utente vedeva era la schermata bianca di Next:
 * "Application error: a client-side exception has occurred". Succede quando i file
 * JavaScript della pagina aperta non corrispondono più a quelli pubblicati su
 * Vercel (tipico dopo un aggiornamento: poi basta il tasto "indietro").
 * Qui l'errore viene riconosciuto e l'app si ricarica da sola.
 */

/** Riconosce gli errori tipici di una build vecchia rimasta aperta. */
export function eErroreDiVersione(errore: unknown): boolean {
  if (!errore) return false;
  const e = errore as { name?: string; message?: string; digest?: string };
  const testo = `${e.name || ''} ${e.message || ''} ${e.digest || ''}`;
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|Loading CSS chunk|missing required error components|Client manifest|__next_f/i.test(
    testo
  );
}

/** Ricarica una sola volta ogni 20 secondi: evita loop se il problema è lato server. */
export function ricaricaUnaVolta(): boolean {
  try {
    const chiave = 'app_ricarica_per_versione';
    const ultima = Number(window.sessionStorage.getItem(chiave) || 0);
    if (Date.now() - ultima < 20000) return false;
    window.sessionStorage.setItem(chiave, String(Date.now()));
  } catch {
    /* sessionStorage non disponibile: si prova comunque una ricarica */
  }
  window.location.reload();
  return true;
}

/**
 * Quante volte l'app è andata in errore in questa scheda.
 * Serve a capire se è un caso isolato o un blocco che si ripete.
 */
export function contaErrori(): number {
  try {
    const chiave = 'app_errori_totali';
    const quanti = Number(window.sessionStorage.getItem(chiave) || 0) + 1;
    window.sessionStorage.setItem(chiave, String(quanti));
    return quanti;
  } catch {
    return 1;
  }
}

/**
 * Il ripristino automatico si ferma dopo 3 tentativi: se anche quello non basta
 * il problema non è la cache, e non ha senso continuare a ricaricare la pagina.
 * Il tasto "Ripristina e riapri" resta sempre disponibile.
 */
export function puoRipristinare(): boolean {
  try {
    const chiave = 'app_ripristini_totali';
    const quanti = Number(window.localStorage.getItem(chiave) || 0);
    if (quanti >= 3) return false;
    window.localStorage.setItem(chiave, String(quanti + 1));
    return true;
  } catch {
    return true;
  }
}

/**
 * RIPRISTINO TOTALE — serve quando la pagina è "incastrata": ogni ricarica torna
 * sulla stessa schermata d'errore (tipico di un service worker che continua a
 * servire una copia vecchia della pagina, o di una cache corrotta).
 *
 * Non tocca i dati e non tocca le impostazioni: cancella solo le cache del
 * browser, disinstalla il service worker e ricarica con un indirizzo "pulito".
 */
export async function ripristinaApp(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const registrazioni = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrazioni.map((reg) => reg.unregister()));
    }
  } catch {
    /* niente service worker: si prosegue */
  }

  try {
    if (typeof caches !== 'undefined') {
      const nomi = await caches.keys();
      await Promise.all(nomi.map((nome) => caches.delete(nome)));
    }
  } catch {
    /* cache non disponibile: si prosegue */
  }

  try {
    window.sessionStorage.clear();
  } catch {
    /* nulla da pulire */
  }

  // Indirizzo con parametro univoco: il browser non può riusare la copia vecchia
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('ripristino', String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}

/** Ripristino automatico: solo se non è già stato provato troppe volte. */
export async function ripristinaSePossibile(): Promise<void> {
  if (!puoRipristinare()) return;
  await ripristinaApp();
}


