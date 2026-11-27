'use client';

import { useEffect } from 'react';
import { contaErrori, eErroreDiVersione, ricaricaUnaVolta, ripristinaApp, ripristinaSePossibile } from '@/lib/erroriVersione';

/**
 * Ultima rete di sicurezza: scatta se l'errore avviene nel layout radice, dove
 * `error.tsx` non arriva. Come l'altra: al primo errore di versione ricarica,
 * se l'errore si ripete fa il ripristino totale (cache + service worker).
 */
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Errore applicazione (radice):', error);
    const quanti = contaErrori();
    if (quanti >= 2) {
      void ripristinaSePossibile();
      return;
    }
    if (eErroreDiVersione(error)) ricaricaUnaVolta();
  }, [error]);

  const messaggio = `${error?.name || 'Error'}: ${error?.message || ''}${error?.digest ? ` (${error.digest})` : ''}`;

  return (
    <html lang="it" className="h-full">
      <body className="h-full" style={{ margin: 0 }}>
        <div
          style={{
            minHeight: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 24,
            textAlign: 'center',
            fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
            background: '#fafafa',
            color: '#18181b',
          }}
        >
          <p style={{ fontSize: 28, margin: 0 }}>🛠️</p>
          <h1 style={{ fontSize: 16, fontWeight: 900, textTransform: 'uppercase', margin: 0 }}>
            L&apos;app si è bloccata su una versione vecchia
          </h1>
          <p style={{ fontSize: 13, color: '#71717a', maxWidth: 340, margin: 0 }}>
            Il tasto qui sotto ripulisce la copia vecchia e la riapre pulita:
            <b> non si perde nessun dato</b>.
          </p>
          <button
            type="button"
            onClick={() => void ripristinaApp()}
            style={{
              height: 44,
              padding: '0 20px',
              borderRadius: 16,
              background: '#0284c7',
              color: '#fff',
              border: 0,
              fontSize: 13,
              fontWeight: 900,
              textTransform: 'uppercase',
              letterSpacing: 0.5,
            }}
          >
            Ripristina e riapri
          </button>
          <p style={{ fontSize: 10, color: '#a1a1aa', maxWidth: 400, wordBreak: 'break-word', margin: 0 }}>
            {messaggio}
          </p>
        </div>
      </body>
    </html>
  );
}
