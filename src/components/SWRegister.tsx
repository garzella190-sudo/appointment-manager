'use client';

import { useEffect } from 'react';
import { eErroreDiVersione, ricaricaUnaVolta } from '@/lib/erroriVersione';

/** File del service worker (cambiare nome forza il reinstallo) */
const SW_URL = '/sw-v13.js';
/** Controllo periodico mentre l'app resta aperta */
const INTERVALLO_MS = 30 * 60 * 1000;
/** Controllo della versione pubblicata (più frequente: è leggerissimo) */
const INTERVALLO_VERSONE_MS = 2 * 60 * 1000;

/**
 * Registra il service worker e forza l'aggiornamento automatico all'apertura dell'app.
 *
 * Quando si apre l'app (anche sulla schermata di login, quindi senza sessione) il browser
 * rivalida il worker (`updateViaCache: 'none'` + header no-store lato server); se c'è una
 * versione nuova questa prende subito il controllo (`skipWaiting` + `clients.claim`) e la
 * pagina si ricarica da sola, così le modifiche deployate si vedono senza svuotare la cache.
 *
 * In più tiene d'occhio la versione pubblicata (`/api/build-id`): se pubblichiamo mentre la
 * pagina è aperta, i file JavaScript cambiano nome e la pagina vecchia — appena si naviga,
 * per esempio con il tasto "indietro" — andrebbe in errore. Appena la versione cambia,
 * l'app si ricarica da sola: l'utente non vede più la schermata bianca di Next.
 */
export default function SWRegister() {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let registration: ServiceWorkerRegistration | undefined;
    let intervallo: ReturnType<typeof setInterval> | undefined;
    let ricaricando = false;

    /** Attiva subito il worker in attesa */
    const attivaSubito = (worker?: ServiceWorker | null) => {
      worker?.postMessage({ type: 'SKIP_WAITING' });
    };

    /** Cerca aggiornamenti e attiva quello eventualmente pronto */
    const controllaAggiornamenti = () => {
      if (!registration) return;
      registration
        .update()
        .then(() => attivaSubito(registration?.waiting))
        .catch(() => {
          /* offline o rete instabile: si riproverà al prossimo avvio */
        });
    };

    // ── Versione pubblicata vs versione aperta ────────────────────────────────
    let buildIniziale: string | null = null;
    let fermo = false;

    const leggiBuild = async (): Promise<string | null> => {
      try {
        const risposta = await fetch('/api/build-id', { cache: 'no-store' });
        if (!risposta.ok) return null;
        const dati = (await risposta.json()) as { id?: string };
        return dati.id || null;
      } catch {
        return null;
      }
    };

    const controllaVersione = async () => {
      if (fermo || ricaricando) return;
      const attuale = await leggiBuild();
      if (!attuale) return;
      if (!buildIniziale) {
        buildIniziale = attuale;
        return;
      }
      if (attuale !== buildIniziale) {
        fermo = true;
        ricaricando = true;
        window.location.reload();
      }
    };

    // Errori causati da file di una versione vecchia (fuori dal render: nessun boundary li vede)
    const suErroreGlobale = (evento: ErrorEvent) => {
      if (eErroreDiVersione(evento.error) || eErroreDiVersione(evento.message)) ricaricaUnaVolta();
    };
    const suPromiseRespinta = (evento: PromiseRejectionEvent) => {
      if (eErroreDiVersione(evento.reason)) ricaricaUnaVolta();
    };

    window.addEventListener('error', suErroreGlobale);
    window.addEventListener('unhandledrejection', suPromiseRespinta);

    void controllaVersione();
    const intervalloVersioni = setInterval(() => void controllaVersione(), INTERVALLO_VERSONE_MS);

    // Se il service worker non è disponibile si tiene comunque il controllo di versione
    if (!('serviceWorker' in navigator)) {
      return () => {
        if (intervalloVersioni) clearInterval(intervalloVersioni);
        window.removeEventListener('error', suErroreGlobale);
        window.removeEventListener('unhandledrejection', suPromiseRespinta);
      };
    }

    const suVisibilita = () => {
      if (document.visibilityState === 'visible') {
        controllaAggiornamenti();
        void controllaVersione();
      }
    };

    const suControllerChange = () => {
      if (ricaricando) return;
      ricaricando = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', suControllerChange);

    navigator.serviceWorker
      .register(SW_URL, { updateViaCache: 'none' })
      .then((reg) => {
        registration = reg;

        // Controllo immediato all'apertura + uno di sicurezza dopo il primo render
        controllaAggiornamenti();
        setTimeout(controllaAggiornamenti, 3000);

        // Un nuovo worker installato prende subito il controllo (senza prompt)
        reg.addEventListener('updatefound', () => {
          const nuovo = reg.installing;
          nuovo?.addEventListener('statechange', () => {
            if (nuovo.state === 'installed' && navigator.serviceWorker.controller) {
              attivaSubito(nuovo);
            }
          });
        });

        intervallo = setInterval(controllaAggiornamenti, INTERVALLO_MS);
        document.addEventListener('visibilitychange', suVisibilita);
      })
      .catch((error) => {
        console.log('SW registration failed:', error);
      });

    return () => {
      if (intervallo) clearInterval(intervallo);
      if (intervalloVersioni) clearInterval(intervalloVersioni);
      document.removeEventListener('visibilitychange', suVisibilita);
      navigator.serviceWorker.removeEventListener('controllerchange', suControllerChange);
      window.removeEventListener('error', suErroreGlobale);
      window.removeEventListener('unhandledrejection', suPromiseRespinta);
    };
  }, []);

  return null;
}
