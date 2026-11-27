'use client';

import { useEffect } from 'react';
import { eErroreDiVersione, ricaricaUnaVolta } from '@/lib/erroriVersione';

/**
 * Ultima rete di sicurezza: scatta se l'errore avviene nel layout radice, dove
 * `error.tsx` non arriva. Anche qui, se la causa è una versione vecchia rimasta
 * aperta dopo una pubblicazione, la pagina si ricarica da sola.
 */
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Errore applicazione (radice):', error);
    if (eErroreDiVersione(error)) ricaricaUnaVolta();
  }, [error]);

  return (
    <html lang="it" className="h-full">
      <body className="h-full">
        <div
          style={{
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            padding: 24,
            textAlign: 'center',
            fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
            background: '#fafafa',
            color: '#18181b',
          }}
        >
          <p style={{ fontSize: 28, margin: 0 }}>🛠️</p>
          <h1 style={{ fontSize: 16, fontWeight: 900, textTransform: 'uppercase', margin: 0 }}>
            Qualcosa non ha funzionato
          </h1>
          <p style={{ fontSize: 13, color: '#71717a', maxWidth: 320, margin: 0 }}>
            L&apos;app si è confusa per un aggiornamento in corso. Ricarica: non si perde niente.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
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
            Ricarica
          </button>
        </div>
      </body>
    </html>
  );
}
