import { NextResponse } from 'next/server';

/**
 * Restituisce l'identificativo della build attualmente online.
 *
 * Serve a chi ha la pagina già aperta: quando pubblichiamo una versione nuova i
 * file JavaScript cambiano nome e la pagina vecchia, appena prova a navigare
 * (per esempio con il tasto "indietro"), cerca file che non esistono più e si
 * rompe con "Application error: a client-side exception has occurred".
 * Confrontando questo valore con quello letto all'apertura, l'app capisce che è
 * il momento di ricaricarsi da sola.
 */
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  const id =
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.NEXT_PUBLIC_BUILD_ID ||
    'dev';

  return NextResponse.json(
    { id },
    {
      headers: {
        // Mai in cache: serve a scoprire subito le nuove pubblicazioni
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );
}
