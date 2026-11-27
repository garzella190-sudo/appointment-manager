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
 * - Errore che si ripete: RIPRISTINO TOTALE automatico (cache + service worker),
 *   così la pagina non resta più "incastrata" su nessuna schermata.
 * - In ogni caso ci sono il tasto Ripristina e il dettaglio tecnico da mandarci.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [dettaglio, setDettaglio] = useState(false);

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

  const messaggio = `${error?.name || 'Error'}: ${error?.message || ''}${error?.digest ? ` (${error.digest})` : ''}`;

  return (
    <div className="h-full w-full flex flex-col items-center justify-center gap-3 px-6 py-8 text-center bg-zinc-50 dark:bg-zinc-950 overflow-y-auto">
      <p className="text-3xl">🛠️</p>
      <h1 className="text-lg font-black uppercase tracking-tight text-zinc-900 dark:text-zinc-100">
        L&apos;app si è bloccata su una versione vecchia
      </h1>
      <p className="max-w-sm text-sm text-zinc-500 dark:text-zinc-400">
        Succede quando aggiorniamo l&apos;app mentre è aperta. Il tasto qui sotto ripulisce la copia
        vecchia e la riapre pulita: <b>non si perde nessun dato</b>.
      </p>

      <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-2 w-full max-w-sm">
        <button
          type="button"
          onClick={() => void ripristinaApp()}
          className="w-full sm:w-auto h-11 px-5 rounded-2xl bg-sky-600 text-white text-sm font-black uppercase tracking-wider active:scale-95"
        >
          Ripristina e riapri
        </button>
        <button
          type="button"
          onClick={() => reset()}
          className="w-full sm:w-auto h-11 px-5 rounded-2xl border border-zinc-300 dark:border-zinc-700 text-sm font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200 active:scale-95"
        >
          Riprova
        </button>
      </div>

      <button
        type="button"
        onClick={() => setDettaglio((v) => !v)}
        className="mt-3 text-[10px] font-black uppercase tracking-widest text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
      >
        {dettaglio ? 'Nascondi dettaglio' : 'Mostra dettaglio (per assistenza)'}
      </button>
      {dettaglio && (
        <pre className="w-full max-w-lg text-left text-[10px] leading-relaxed whitespace-pre-wrap break-words rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 text-zinc-500 select-text">
          {messaggio}
          {'\n'}
          pagina: {typeof window !== 'undefined' ? window.location.href : ''}
        </pre>
      )}
    </div>
  );
}
