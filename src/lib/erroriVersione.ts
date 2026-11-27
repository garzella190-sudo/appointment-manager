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
