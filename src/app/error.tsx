'use client';

import { useEffect, useState } from 'react';
import {
  contaErrori,
  eErroreDiVersione,
  ricaricaUnaVolta,
  ripristinaApp,
  ripristinaSePossibile,
} from '@/lib/erroriVersione';

/**
 * Schermata di emergenza dell'app (sostituisce quella bianca di Next:
 * "Application error: a client-side exception has occurred").
 *
 * - Primo errore di versione (dopo una pubblicazione): ricarica da sola.
 * - Errore che si ripete: RIPRISTINO TOTALE automatico (cache + service worker).
 * - Mostra sempre il dettaglio tecnico con lo stack: serve a chi deve ripararlo.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [copiato, setCopiato] = useState(false);

  useEffect(() => {
    console.error('Errore applicazione:', error);
    const quanti = contaErrori();

    if (quanti >= 2) {
      // Si ripete: quasi sempre è una pagina o una cache vecchia rimasta in ostaggio
      void ripristinaSePossibile();
      return;
    }
    if (eErroreDiVersione(error)) ricaricaUnaVolta();
  }, [error]);

  const dettagli = [
    `${error?.name || 'Error'}: ${error?.message || ''}${error?.digest ? ` (${error.digest})` : ''}`,
    `pagina: ${typeof window !== 'undefined' ? window.location.href : ''}`,
    `versione: ${typeof navigator !== 'undefined' ? navigator.userAgent : ''}`,
    '--- stack ---',
    (error?.stack || 'stack non disponibile')
      .split('\n')
      .slice(0, 14)
      .join('\n'),
  ].join('\n');

  const copia = async () => {
    try {
      await navigator.clipboard.writeText(dettagli);
      setCopiato(true);
      window.setTimeout(() => setCopiato(false), 2500);
    } catch {
      setCopiato(false);
    }
  };

  return (
    <div className="h-full w-full flex flex-col items-center gap-3 px-4 py-6 text-center bg-zinc-50 dark:bg-zinc-950 overflow-y-auto">
      <p className="text-3xl">🛠️</p>
      <h1 className="text-base font-black uppercase tracking-tight text-zinc-900 dark:text-zinc-100">
        Qualcosa si è rotto in questa pagina
      </h1>
      <p className="max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
        I tuoi dati sono al sicuro. Prova a ricaricare; se resta così, copia il dettaglio qui sotto e
        mandalo a chi segue l&apos;app.
      </p>

      <div className="flex flex-col sm:flex-row items-center justify-center gap-2 w-full max-w-sm">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="w-full sm:w-auto h-11 px-5 rounded-2xl bg-sky-600 text-white text-sm font-black uppercase tracking-wider active:scale-95"
        >
          Ricarica
        </button>
        <button
          type="button"
          onClick={() => reset()}
          className="w-full sm:w-auto h-11 px-5 rounded-2xl border border-zinc-300 dark:border-zinc-700 text-sm font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200 active:scale-95"
        >
          Riprova
        </button>
        <button
          type="button"
          onClick={() => void ripristinaApp()}
          className="w-full sm:w-auto h-11 px-4 rounded-2xl border border-zinc-300 dark:border-zinc-700 text-[11px] font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 active:scale-95"
        >
          Ripristina app
        </button>
      </div>

      <div className="w-full max-w-2xl">
        <div className="flex items-center justify-between gap-2 mb-1">
          <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400">
            Dettaglio tecnico
          </p>
          <button
            type="button"
            onClick={() => void copia()}
            className="text-[10px] font-black uppercase tracking-widest text-sky-600 dark:text-sky-400 active:scale-95"
          >
            {copiato ? 'Copiato ✓' : 'Copia dettagli'}
          </button>
        </div>
        <pre className="text-left text-[10px] leading-relaxed whitespace-pre-wrap break-words rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 text-zinc-500 select-text max-h-72 overflow-y-auto">
          {dettagli}
        </pre>
      </div>
    </div>
  );
}
