'use client';

import { useEffect } from 'react';
import { eErroreDiVersione, ricaricaUnaVolta } from '@/lib/erroriVersione';

/**
 * Schermata di emergenza dell'app (sostituisce quella bianca di Next:
 * "Application error: a client-side exception has occurred").
 *
 * Se l'errore è causato da una versione vecchia rimasta aperta dopo una
 * pubblicazione, la pagina si ricarica da sola; altrimenti si offre il tasto
 * Ricarica, così l'utente non resta bloccato su un foglio bianco.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Errore applicazione:', error);
    if (eErroreDiVersione(error)) ricaricaUnaVolta();
  }, [error]);

  return (
    <div className="h-full w-full flex flex-col items-center justify-center gap-4 px-6 text-center bg-zinc-50 dark:bg-zinc-950">
      <p className="text-3xl">🛠️</p>
      <h1 className="text-lg font-black uppercase tracking-tight text-zinc-900 dark:text-zinc-100">
        Qualcosa non ha funzionato
      </h1>
      <p className="max-w-sm text-sm text-zinc-500 dark:text-zinc-400">
        L&apos;app si è confusa per un aggiornamento in corso. Ricarica: non si perde niente.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="h-11 px-5 rounded-2xl bg-sky-600 text-white text-sm font-black uppercase tracking-wider active:scale-95"
        >
          Ricarica
        </button>
        <button
          type="button"
          onClick={() => reset()}
          className="h-11 px-5 rounded-2xl border border-zinc-300 dark:border-zinc-700 text-sm font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200 active:scale-95"
        >
          Riprova
        </button>
      </div>
    </div>
  );
}
