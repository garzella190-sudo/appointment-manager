import { NextResponse } from 'next/server';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  programmaPromemoriaEmail,
  programmaPromemoriaImpegno,
  riallineaPromemoriaInCoda,
  sendReminderImpegnoEmailAction
} from '@/actions/notifications';
import { notificaCambioCalendario } from '@/lib/pushHelper';
import { dataOraBreveItalia, momentoPromemoriaGuida } from '@/lib/oraItalia';
import { Resend } from 'resend';

/**
 * Cron dei promemoria. Due lavori, entrambi IDEMPOTENTI (colonne `promemoria_*`):
 *
 * 1) RETE DI SICUREZZA per il promemoria al CLIENTE.
 *    Il promemoria vero non passa più da qui: alla prenotazione viene programmato
 *    su Resend per l'istante esatto "inizio guida − 24 ore" (`programmaPromemoriaEmail`),
 *    così non serve nessun cron frequente. Questo giro recupera solo le guide rimaste
 *    senza programmazione (inserite da versioni precedenti, o se la programmazione è
 *    fallita) che iniziano entro 24 ore: per loro la mail parte subito.
 *
 * 2) PROMEMORIA AL PROPRIETARIO DEL CALENDARIO per gli "altri impegni" con preavviso
 *    (`promemoria_minuti`: 120/240/720/1440): push + email all'istruttore del
 *    calendario, poi marca l'invio.
 *
 * NB: il punto 2 per essere puntuale richiede che questo endpoint venga chiamato
 * spesso (consigliato ogni 15 minuti). Il cron di Vercel su piano Hobby gira una
 * volta al giorno: vedi le istruzioni nei file di migrazione per schedularlo da
 * Supabase (pg_cron) o con un servizio esterno.
 */
export const dynamic = 'force-dynamic';

/** Preavvisi ammessi per il promemoria al proprietario (minuti) */
const PREAVVISI_AMMESSI = [120, 240, 720, 1440];

/** Preavviso del promemoria al cliente: 24 ore prima dell'orario della guida. */
const ANTICIPO_PROMEMORIA_MS = 24 * 60 * 60 * 1000;

/** Mittente e indirizzo sicuro usati dalla diagnostica */
const SENDER_EMAIL = 'Autoscuola Toscana <notifiche@guide.autoscuolatoscanasnc.it>';
const INDIRIZZO_PROVA = 'manueleautoscuola@gmail.com';

type RigaPromemoria = {
  id: string;
  inizio: string | null;
  data: string;
  istruttore_id: string | null;
  promemoria_minuti?: number | null;
  promemoria_email_inviato_il?: string | null;
  /** ID dell'email di promemoria già programmata su Resend */
  promemoria_email_id?: string | null;
  clienti?: { nome?: string | null; cognome?: string | null } | { nome?: string | null; cognome?: string | null }[] | null;
  istruttori?: { nome?: string | null; cognome?: string | null; email?: string | null } | { nome?: string | null; cognome?: string | null; email?: string | null }[] | null;
};

export async function GET(request: Request) {
  // Vercel inietta questo header quando fa scattare il cron (se CRON_SECRET è configurato).
  const authHeader = request.headers.get('authorization');
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    console.warn('Unauthorized cron invocation attempted');
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const supabase = createAdminClient();

  // ── DIAGNOSTICA (temporanea) ──────────────────────────────────────────────
  // Chiamando l'endpoint con ?diagnostica=1 non si invia nessun promemoria: si
  // ottiene lo stato tecnico e una prova di programmazione su Resend (mail di
  // test verso l'autoscuola, annullata subito). Serve a capire perché una mail
  // non arriva senza poter leggere i log di Vercel.
  if (new URL(request.url).searchParams.get('diagnostica') === '1') {
    return NextResponse.json(
      await diagnosticaPromemoria(supabase, new URL(request.url).searchParams)
    );
  }

  // ── RECUPERO DEI PROMEMORIA MANCANTI (una tantum, ?recupera=1) ────────────
  // Le guide prenotate PRIMA dell'introduzione della programmazione non hanno
  // nessuna mail in coda: qui si sistema tutto in un colpo.
  if (new URL(request.url).searchParams.get('recupera') === '1') {
    return NextResponse.json(await recuperaPromemoria(supabase));
  }

  // ── PUSH MANUALE DI UN IMPEGNO (protetta) ────────────────────────────────
  // ?spingi=<idAppuntamento> con header `x-chiave: <RESEND_WEBHOOK_SECRET>`
  // Fa partire subito la push dell'impegno, SENZA spedire nessuna mail.
  // Serve per prove mirate senza consumare quota Resend.
  const spingi = new URL(request.url).searchParams.get('spingi');
  if (spingi) {
    const chiave = request.headers.get('x-chiave');
    if (!process.env.RESEND_WEBHOOK_SECRET || chiave !== process.env.RESEND_WEBHOOK_SECRET) {
      return NextResponse.json({ ok: false, errore: 'non autorizzato' }, { status: 401 });
    }
    return NextResponse.json(await spingiPushImpegno(supabase, spingi));
  }

  // ── RIALLINEAMENTO DEI PROMEMORIA IN CODA (?riallinea=1) ──────────────────
  // Sistema i promemoria programmati su un orario sbagliato: crea la mail nuova
  // all'orario corretto e solo dopo annulla la vecchia. Non invia nulla sul momento.
  // Con &prova=1 si limita a ELENCARE cosa sistemerebbe, senza toccare nulla.
  if (new URL(request.url).searchParams.get('riallinea') === '1') {
    const parametri = new URL(request.url).searchParams;
    return NextResponse.json(
      await riallineaPromemoriaInCodaTutti(supabase, parametri.get('prova') === '1')
    );
  }

  // ── 1) RETE DI SICUREZZA per i promemoria ai clienti ──────────────────────
  //
  // Il promemoria NON dipende più da questo cron: alla prenotazione viene
  // PROGRAMMATO su Resend per l'istante esatto "inizio guida − 24 ore".
  // Qui si recuperano gli appuntamenti rimasti senza programmazione (guide inserite
  // da versioni precedenti, programmazione fallita, oppure prenotate oltre i 30
  // giorni consentiti da Resend): per quelli entro 24 ore la mail parte subito,
  // per gli altri viene programmata normalmente.
  const adesso = new Date();
  /**
   * Finestra guardata: da 2 ore a 29 giorni.
   * - entro 24 ore → `programmaPromemoriaEmail` invia subito;
   * - oltre → programma per "inizio − 24h" (utile per le guide che al momento
   *   della prenotazione erano troppo lontane per Resend: vengono agganciate
   *   appena rientrano nei 30 giorni).
   */
  const limitePromemoria = new Date(adesso.getTime() + 29 * 24 * 60 * 60 * 1000);
  /**
   * Guida fra meno di 2 ore: il promemoria non serve (arriverebbe insieme alla mail
   * di conferma). Serve solo a non tempestare di mail chi prenota all'ultimo.
   */
  const minimoPreavviso = new Date(adesso.getTime() + 2 * 60 * 60 * 1000);

  /**
   * ORARIO DI INVIO.
   * Fra le 21:00 e le 06:00 italiane le mail ai clienti non partono: restano in coda
   * e vengono spedite al primo giro utile, sempre prima della guida.
   * NB: la soglia è 6 e non 7 perché il cron di Vercel gira alle 05:30 UTC, cioè le
   * 06:30 italiane d'inverno: con la soglia a 7 la rete di sicurezza non girava mai.
   * I promemoria degli impegni (sotto) NON sono toccati: lì conta il preavviso scelto.
   */
  const oraItaliana = Number(
    new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', hour12: false }).format(adesso)
  );
  const orarioUtile = oraItaliana >= 6 && oraItaliana < 21;

  /**
   * Cerca SOLO le guide rimaste senza promemoria.
   *
   * Il filtro sta nella query e non nel codice: con il cron ogni minuto, scaricare
   * ogni volta tutti gli appuntamenti per poi scartarli sarebbe traffico inutile.
   */
  const cerca = (conMarcatori: boolean) => {
    const colonne = conMarcatori
      ? 'id, send_email, stato, inizio, promemoria_email_inviato_il, promemoria_email_id, clienti!inner ( email )'
      : 'id, send_email, stato, inizio';

    let query = supabase
      .from('appuntamenti')
      .select(colonne)
      .eq('send_email', true)
      .neq('stato', 'annullato')
      .gte('inizio', minimoPreavviso.toISOString())
      .lte('inizio', limitePromemoria.toISOString());

    if (conMarcatori) {
      query = query
        // Nessuna mail programmata e nessuna già inviata = c'è un buco da coprire
        .is('promemoria_email_id', null)
        .is('promemoria_email_inviato_il', null)
        // Cliente senza indirizzo: non c'è nulla da spedire. Escluderlo qui evita di
        // ritentare (e fallire) ogni minuto: 1440 tentativi al giorno per un dato mancante.
        .not('clienti.email', 'is', null);
    }

    return query.order('inizio', { ascending: true }).limit(200);
  };

  let appointments: unknown[] = [];

  if (!orarioUtile) {
    console.log(`Promemoria ai clienti sospesi: sono le ${oraItaliana} in Italia (si inviano fra le 07:00 e le 21:00)`);
  } else {
    let { data, error } = await cerca(true);

    if (error && /promemoria_email_id|promemoria_email_inviato_il/.test(error.message)) {
      console.warn('Colonne promemoria assenti: esegui la migrazione 20261113180000_promemoria_programmato.sql');
      ({ data, error } = await cerca(false));
    } else if (error) {
      console.error('Error fetching appointments for cron:', error.message);
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    appointments = data || [];
  }

  const risultatiClienti: { id: string; inviato: boolean; saltato: boolean; errore?: string }[] = [];

  for (const apt of appointments) {
    const riga = apt as unknown as RigaPromemoria;
    // Già inviato o già programmato su Resend: niente da fare
    if (riga.promemoria_email_inviato_il || riga.promemoria_email_id) {
      risultatiClienti.push({ id: riga.id, inviato: false, saltato: true });
      continue;
    }
    try {
      // Guida entro 24 ore senza programmazione: la mail parte subito (una volta sola,
      // perché `programmaPromemoriaEmail` marca l'invio).
      const res = await programmaPromemoriaEmail(riga.id);
      risultatiClienti.push({
        id: riga.id,
        inviato: Boolean(res.success),
        saltato: Boolean((res as { saltato?: boolean }).saltato),
        errore: (res as { error?: string }).error,
      });
    } catch (err: unknown) {
      const messaggio = err instanceof Error ? err.message : 'errore sconosciuto';
      console.error(`Error sending reminder for ${riga.id}:`, err);
      risultatiClienti.push({ id: riga.id, inviato: false, saltato: false, errore: messaggio });
    }
  }

  // ── 2) Promemoria al PROPRIETARIO per gli "altri impegni" ────────────────
  const { esiti: risultatiImpegni, inAttesa } = await inviaPromemoriaImpegni(supabase);

  console.log(
    `Cron promemoria: ${risultatiClienti.filter(r => r.inviato).length} email ai clienti, ` +
    `${risultatiClienti.filter(r => r.saltato).length} già inviate in passato, ` +
    `${risultatiImpegni.filter(r => r.inviato).length} promemoria impegni`
  );

  return NextResponse.json({
    success: true,
    clienti: {
      valutati: risultatiClienti.length,
      inviati: risultatiClienti.filter(r => r.inviato).length,
      saltati: risultatiClienti.filter(r => r.saltato).length,
      /** Le mail ai clienti partono solo fra le 07:00 e le 21:00 italiane */
      orarioUtile,
      oraItaliana,
      /** Finestra guardata: guide che iniziano fra 2 e 24 ore da adesso */
      finestra: { da: minimoPreavviso.toISOString(), a: limitePromemoria.toISOString() },
      dettaglio: risultatiClienti,
    },
    impegni: {
      valutati: risultatiImpegni.length,
      inviati: risultatiImpegni.filter(r => r.inviato).length,
      /** Impegni con promemoria impostato ma non ancora scattato (con l'ora prevista) */
      inAttesa,
      dettaglio: risultatiImpegni,
    },
  });
}

/**
 * Impegni il cui preavviso è scattato e non ancora avvisati: push + email al
 * proprietario del calendario, poi `promemoria_inviato_il = now()`.
 * Restituisce anche quelli IN ATTESA con l'ora in cui partirà l'avviso: chiamando
 * l'endpoint a mano si vede subito se e quando il promemoria è programmato.
 */
async function inviaPromemoriaImpegni(
  supabase: ReturnType<typeof createAdminClient>
): Promise<{
  esiti: { id: string; inviato: boolean; saltato?: boolean; errore?: string }[];
  inAttesa: { id: string; avvisoAlle: string; preavvisoMinuti: number }[];
}> {
  const esiti: { id: string; inviato: boolean; saltato?: boolean; errore?: string }[] = [];
  const inAttesa: { id: string; avvisoAlle: string; preavvisoMinuti: number }[] = [];

  const cercaCandidati = (conEmailId: boolean) =>
    supabase
      .from('appuntamenti')
      .select(`
        id, inizio, data, durata, istruttore_id, promemoria_minuti, promemoria_inviato_il${conEmailId ? ', promemoria_email_id' : ''},
        clienti ( nome, cognome ),
        istruttori ( nome, cognome, email )
      `)
      .not('promemoria_minuti', 'is', null)
      .is('promemoria_inviato_il', null)
      .neq('stato', 'annullato');

  let { data: candidati, error } = await cercaCandidati(true);

  // Migrazione della programmazione non applicata: si lavora senza quella colonna
  // (l'email verrà inviata subito dal cron invece che programmata su Resend).
  if (error && /promemoria_email_id/.test(error.message)) {
    console.warn('Colonna promemoria_email_id assente: promemoria impegni senza programmazione');
    ({ data: candidati, error } = await cercaCandidati(false));
  }

  if (error) {
    if (/promemoria_minuti|promemoria_inviato_il/.test(error.message)) {
      console.warn('Colonne promemoria impegni assenti: promemoria al proprietario disattivati fino alla migrazione');
      return { esiti, inAttesa };
    }
    console.error('Errore lettura impegni con promemoria:', error.message);
    return { esiti, inAttesa };
  }

  const adesso = Date.now();

  for (const rigaGrezza of candidati || []) {
    const riga = rigaGrezza as unknown as RigaPromemoria;
    const preavviso = Number(riga.promemoria_minuti);
    if (!PREAVVISI_AMMESSI.includes(preavviso)) continue;

    const inizio = new Date(riga.inizio || riga.data).getTime();
    if (Number.isNaN(inizio)) continue;

    const quandoAvvisare = inizio - preavviso * 60000;
    if (adesso < quandoAvvisare) {
      // troppo presto: si riporta quando partirà (diagnostica)
      inAttesa.push({ id: riga.id, avvisoAlle: new Date(quandoAvvisare).toISOString(), preavvisoMinuti: preavviso });
      continue;
    }
    if (adesso > inizio) continue;         // impegno già iniziato/finito

    const istruttore = Array.isArray(riga.istruttori) ? riga.istruttori[0] : riga.istruttori;
    const ufficio = Array.isArray(riga.clienti) ? riga.clienti[0] : riga.clienti;
    const nomeImpegno = ufficio?.cognome || 'Impegno';
    const giorno = dataOraBreveItalia(riga.inizio || riga.data);

    // ── PRENOTAZIONE ATOMICA (push + email insieme) ─────────────────────────
    // Si scrive il marcatore *prima* di avvisare, con un UPDATE condizionato:
    // se due giri di cron si sovrappongono, solo uno trova la riga ancora da
    // marcare. Senza questo, la push e la mail partivano due volte.
    const marcatoAlle = new Date().toISOString();
    const { data: prenotato, error: errorePrenotazione } = await supabase
      .from('appuntamenti')
      .update({ promemoria_inviato_il: marcatoAlle })
      .eq('id', riga.id)
      .is('promemoria_inviato_il', null)
      .select('id');

    if (errorePrenotazione) {
      if (/promemoria_inviato_il/.test(errorePrenotazione.message)) {
        // Colonna assente: si prosegue senza marcatore (come prima della migrazione)
        console.warn('Colonna promemoria_inviato_il assente: promemoria senza marcatore');
      } else {
        esiti.push({ id: riga.id, inviato: false, errore: errorePrenotazione.message });
        continue;
      }
    } else if (!prenotato || prenotato.length === 0) {
      // Un altro giro l'ha già preso in carico
      esiti.push({ id: riga.id, inviato: false, saltato: true });
      continue;
    }

    /** L'invio è fallito: si libera il marcatore così un giro successivo riprova. */
    const rilascia = async () => {
      const { error } = await supabase
        .from('appuntamenti')
        .update({ promemoria_inviato_il: null })
        .eq('id', riga.id)
        .eq('promemoria_inviato_il', marcatoAlle);
      if (error) console.error('Impossibile liberare il promemoria impegno:', error.message);
    };

    try {
      // PUSH al proprietario del calendario
      if (riga.istruttore_id) {
        await notificaCambioCalendario({
          istruttoriCoinvolti: [riga.istruttore_id],
          payload: {
            title: '⏰ Promemoria impegno',
            body: `${nomeImpegno} — ${giorno}`,
            url: '/calendar',
          },
        });
      }

      // EMAIL al proprietario (istruttori.email).
      // Se la mail è già PROGRAMMATA su Resend (promemoria_email_id valorizzato) non
      // si rispedisce: partirebbe due volte. La mail programmata è precisa al minuto,
      // quindi questa è solo la rete di sicurezza per i preavvisi già scattati.
      if (istruttore?.email && !riga.promemoria_email_id) {
        const esito = await sendReminderImpegnoEmailAction(riga.id);
        if (!esito.success) {
          await rilascia();
          esiti.push({ id: riga.id, inviato: false, errore: esito.error });
          continue;
        }
      }

      // Il marcatore è già scritto: l'impegno non riceverà altri avvisi
      esiti.push({ id: riga.id, inviato: true });
    } catch (err: unknown) {
      const messaggio = err instanceof Error ? err.message : 'errore sconosciuto';
      console.error(`Errore promemoria impegno ${riga.id}:`, err);
      await rilascia();
      esiti.push({ id: riga.id, inviato: false, errore: messaggio });
    }
  }

  return { esiti, inAttesa };
}

/**
 * Manda SUBITO la push di un impegno al proprietario del suo calendario, senza
 * spedire nessuna mail e senza aspettare l'orario del preavviso.
 * Usata solo dal comando protetto `?spingi=<id>`.
 */
async function spingiPushImpegno(
  supabase: ReturnType<typeof createAdminClient>,
  id: string
): Promise<Record<string, unknown>> {
  const { data: apt, error } = await supabase
    .from('appuntamenti')
    .select(`
      id, inizio, data, istruttore_id, promemoria_minuti, promemoria_inviato_il,
      clienti ( nome, cognome ),
      istruttori ( nome, cognome, email )
    `)
    .eq('id', id)
    .maybeSingle();

  if (error || !apt) return { ok: false, errore: error?.message || 'impegno non trovato' };

  const cliente = Array.isArray(apt.clienti) ? apt.clienti[0] : apt.clienti;
  const istruttore = Array.isArray(apt.istruttori) ? apt.istruttori[0] : apt.istruttori;
  const nomeImpegno = cliente?.cognome || 'Impegno';
  const quando = new Date(apt.inizio || apt.data);
  const giorno = dataOraBreveItalia(quando);

  const esito = await notificaCambioCalendario({
    istruttoriCoinvolti: [apt.istruttore_id],
    payload: {
      title: '⏰ Promemoria impegno',
      body: `${nomeImpegno} — ${giorno}`,
      url: '/calendar'
    }
  });

  // Marca l'avviso come inviato, così non arriva una seconda volta
  await supabase
    .from('appuntamenti')
    .update({ promemoria_inviato_il: new Date().toISOString() })
    .eq('id', id);

  return {
    ok: true,
    impegno: nomeImpegno,
    quando: quando.toISOString(),
    istruttore: istruttore ? `${istruttore.nome} ${istruttore.cognome}` : null,
    destinatari: esito.destinatari,
    dispositivi: esito.dispositivi,
    mailInviata: false
  };
}

/**
 * RIALLINEAMENTO DI TUTTI I PROMEMORIA IN CODA (?riallinea=1).
 *
 * Confronta l'orario in cui ogni promemoria è programmato con quello che dovrebbe
 * essere (24 ore prima per le guide, preavviso scelto per gli impegni) e sistema
 * quelli sbagliati: nuova mail all'orario giusto, poi annullo della vecchia.
 *
 * Con `soloProva = true` non tocca niente: elenca soltanto cosa farebbe.
 * Non invia mai nulla sul momento: se il momento giusto è passato, lascia stare.
 */
async function riallineaPromemoriaInCodaTutti(
  supabase: ReturnType<typeof createAdminClient>,
  soloProva: boolean
) {
  const adesso = new Date();
  const oggi = adesso.toISOString().slice(0, 10);

  const { data, error } = await supabase
    .from('appuntamenti')
    .select(`
      id, inizio, send_email, promemoria_minuti, promemoria_email_per, promemoria_email_id,
      clienti ( nome, cognome )
    `)
    .neq('stato', 'annullato')
    .gte('data_solo', oggi)
    .gt('inizio', adesso.toISOString())
    .is('promemoria_email_inviato_il', null)
    .limit(500);

  if (error) return { success: false, errore: error.message };

  type Riga = {
    id: string;
    inizio: string | null;
    send_email?: boolean | null;
    promemoria_minuti?: number | null;
    promemoria_email_per?: string | null;
    promemoria_email_id?: string | null;
    clienti?: { nome?: string | null; cognome?: string | null } | { nome?: string | null; cognome?: string | null }[] | null;
  };

  const righe = (data || []) as unknown as Riga[];
  const elenco: Record<string, unknown>[] = [];
  let sistemati = 0;

  for (const riga of righe) {
    const cliente = Array.isArray(riga.clienti) ? riga.clienti[0] : riga.clienti;
    const eImpegno = cliente?.nome === 'UFFICIO';
    const inizio = new Date(riga.inizio || '').getTime();
    if (Number.isNaN(inizio)) continue;

    const atteso = eImpegno
      ? (riga.promemoria_minuti ? inizio - Number(riga.promemoria_minuti) * 60 * 1000 : null)
      : momentoPromemoriaGuida(riga.inizio || null);

    // Nessun promemoria previsto per questa riga
    if (atteso === null) continue;

    // Guida con "invia email" disattivato: non c'è nessuna mail da programmare
    if (!eImpegno && !riga.send_email) continue;

    const inCoda = riga.promemoria_email_per ? new Date(riga.promemoria_email_per).getTime() : null;
    const allineato = inCoda !== null && Math.abs(inCoda - atteso) < 60 * 1000;
    if (allineato) continue;

    const voce: Record<string, unknown> = {
      id: riga.id,
      tipo: eImpegno ? 'impegno' : 'guida',
      riferimento: cliente ? `${cliente.cognome || ''} ${cliente.nome || ''}`.trim() : '',
      inizio: new Date(inizio).toISOString(),
      inCoda: inCoda ? new Date(inCoda).toISOString() : null,
      corretto: new Date(atteso).toISOString(),
      caso: inCoda === null ? 'mancante' : 'disallineato',
      momentoGiaPassato: atteso <= adesso.getTime()
    };

    if (!soloProva && !voce.momentoGiaPassato) {
      const esito = await riallineaPromemoriaInCoda(riga.id);
      voce.esito = esito.success ? ((esito as { saltato?: boolean }).saltato ? 'saltato' : 'sistemato') : 'errore';
      if ('error' in esito && esito.error) voce.errore = esito.error;
      if (voce.esito === 'sistemato') sistemati++;
    }

    elenco.push(voce);
  }

  return {
    success: true,
    modalitaProva: soloProva,
    adesso: adesso.toISOString(),
    esaminate: righe.length,
    daSistemare: elenco.length,
    sistemati,
    dettaglio: elenco
  };
}

/**
 * RECUPERO DEI PROMEMORIA MANCANTI (una tantum, si chiama con ?recupera=1).
 *
 * Le guide prenotate prima dell'introduzione della programmazione non hanno nessuna
 * mail in coda. Qui si programma il promemoria per tutte quelle future e si invia
 * subito per quelle che iniziano entro 24 ore.
 *
 * IDEMPOTENTE: chi ha già `promemoria_email_id` (programmato) o
 * `promemoria_email_inviato_il` (già avvisato) viene saltato, quindi si può
 * rilanciare senza rischiare doppioni.
 */
async function recuperaPromemoria(supabase: ReturnType<typeof createAdminClient>) {
  const adesso = new Date();
  const oggi = adesso.toISOString().slice(0, 10);

  const { data, error } = await supabase
    .from('appuntamenti')
    .select('id, clienti!inner ( email )')
    .eq('send_email', true)
    .neq('stato', 'annullato')
    .gte('data_solo', oggi)
    .is('promemoria_email_id', null)
    .is('promemoria_email_inviato_il', null)
    // Cliente senza indirizzo: escluso alla fonte, non va né controllato né conteggiato
    .not('clienti.email', 'is', null)
    .gt('inizio', adesso.toISOString())
    .order('inizio', { ascending: true })
    .limit(300);

  if (error) {
    return {
      success: false,
      errore: error.message,
      suggerimento: /promemoria_email_id/.test(error.message)
        ? 'Esegui prima la migrazione 20261113180000_promemoria_programmato.sql: senza la colonna promemoria_email_id il recupero non può ricordare cosa ha già programmato.'
        : undefined
    };
  }

  const esiti: { id: string; esito: string; dettaglio?: string }[] = [];

  for (const riga of (data || []) as { id: string }[]) {
    try {
      const res = await programmaPromemoriaEmail(riga.id);
      const saltato = Boolean((res as { saltato?: boolean }).saltato);
      const subito = Boolean((res as { subito?: boolean }).subito);
      esiti.push({
        id: riga.id,
        esito: res.success ? (saltato ? 'saltato' : subito ? 'inviato subito' : 'programmato') : 'errore',
        dettaglio: (res as { error?: string }).error
      });
    } catch (e) {
      esiti.push({ id: riga.id, esito: 'errore', dettaglio: e instanceof Error ? e.message : 'sconosciuto' });
    }
  }

  // ── Impegni con ⏰: stessa cosa, con il preavviso scelto (2/4/12 ore / 1 giorno)
  const esitiImpegni: { id: string; esito: string; dettaglio?: string }[] = [];

  const { data: impegni } = await supabase
    .from('appuntamenti')
    .select('id')
    .not('promemoria_minuti', 'is', null)
    .is('promemoria_email_id', null)
    .is('promemoria_inviato_il', null)
    .gt('inizio', adesso.toISOString())
    .order('inizio', { ascending: true })
    .limit(200);

  for (const riga of (impegni || []) as { id: string }[]) {
    try {
      const res = await programmaPromemoriaImpegno(riga.id);
      const saltato = Boolean((res as { saltato?: boolean }).saltato);
      esitiImpegni.push({
        id: riga.id,
        esito: res.success ? (saltato ? 'saltato' : 'programmato') : 'errore',
        dettaglio: (res as { error?: string }).error
      });
    } catch (e) {
      esitiImpegni.push({ id: riga.id, esito: 'errore', dettaglio: e instanceof Error ? e.message : 'sconosciuto' });
    }
  }

  return {
    success: true,
    adesso: adesso.toISOString(),
    guide: {
      valutati: esiti.length,
      programmati: esiti.filter((e) => e.esito === 'programmato').length,
      inviatiSubito: esiti.filter((e) => e.esito === 'inviato subito').length,
      saltati: esiti.filter((e) => e.esito === 'saltato').length,
      errori: esiti.filter((e) => e.esito === 'errore').length,
      dettaglio: esiti
    },
    impegni: {
      valutati: esitiImpegni.length,
      programmati: esitiImpegni.filter((e) => e.esito === 'programmato').length,
      saltati: esitiImpegni.filter((e) => e.esito === 'saltato').length,
      errori: esitiImpegni.filter((e) => e.esito === 'errore').length,
      dettaglio: esitiImpegni
    }
  };
}

/**
 * DIAGNOSTICA (temporanea, si attiva con ?diagnostica=1).
 *
 * Risponde a "perché il promemoria al cliente non arriva?" senza leggere i log:
 *  - quali colonne della programmazione esistono davvero nel database;
 *  - le prossime guide con l'email attiva e quando sarebbe dovuto partire il
 *    promemoria (24 ore prima dell'inizio);
 *  - una prova REALE di programmazione su Resend: stessa forma della mail vera
 *    (con allegato .ics), verso l'indirizzo dell'autoscuola, annullata subito.
 *
 * Non espone dati personali: solo stato tecnico.
 */
async function diagnosticaPromemoria(
  supabase: ReturnType<typeof createAdminClient>,
  parametri: URLSearchParams
) {
  const resendApiKey = process.env.RESEND_API_KEY;
  const adesso = new Date();
  const fra24h = new Date(adesso.getTime() + ANTICIPO_PROMEMORIA_MS);
  const oggi = adesso.toISOString().slice(0, 10);

  // Se è stato passato un id, si riporta lo STATO dell'email su Resend: serve a
  // capire se la mail programmata è rimasta "scheduled", è stata "delivered"
  // oppure è "failed". Con una API key a permessi limitati la lettura non è
  // consentita (404) e questo spiega anche l'annullamento impossibile.
  const idEmail = parametri.get('id');
  if (idEmail && resendApiKey) {
    try {
      const esito = await new Resend(resendApiKey).emails.get(idEmail);
      return { statoEmail: esito.data ?? null, errore: esito.error ?? null };
    } catch (e) {
      return { statoEmail: null, errore: e instanceof Error ? e.message : String(e) };
    }
  }

  const colonne: Record<string, boolean> = {};
  for (const nome of ['promemoria_email_inviato_il', 'promemoria_email_id', 'promemoria_email_per']) {
    const { error } = await supabase.from('appuntamenti').select(`id, ${nome}`).limit(1);
    colonne[nome] = !error;
  }

  const { data: prossime, error: erroreLettura } = await supabase
    .from('appuntamenti')
    .select('id, inizio, send_email, stato, created_at, clienti ( nome, cognome, email )')
    .eq('send_email', true)
    .neq('stato', 'annullato')
    .gte('data_solo', oggi)
    .order('inizio', { ascending: true })
    .limit(10);

  const righe = (prossime || []) as unknown as {
    id: string;
    inizio: string | null;
    created_at?: string | null;
    clienti?:
      | { nome?: string | null; cognome?: string | null; email?: string | null }
      | { nome?: string | null; cognome?: string | null; email?: string | null }[]
      | null;
  }[];

  const guide = righe.map((riga) => {
    const cliente = Array.isArray(riga.clienti) ? riga.clienti[0] : riga.clienti;
    const inizio = new Date(riga.inizio || '').getTime();
    return {
      id: riga.id,
      inizio: riga.inizio,
      creatoIl: riga.created_at || null,
      haEmailCliente: Boolean(cliente?.email),
      promemoriaDovevaPartireIl: Number.isNaN(inizio)
        ? null
        : (() => {
            const quando = momentoPromemoriaGuida(riga.inizio || null);
            return quando ? new Date(quando).toISOString() : null;
          })(),
      entro24h: !Number.isNaN(inizio) && inizio <= fra24h.getTime()
    };
  });

  const risposta: Record<string, unknown> = {
    adesso: adesso.toISOString(),
    oraItaliana: Number(
      new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', hour12: false }).format(adesso)
    ),
    chiaveResendPresente: Boolean(resendApiKey),
    colonne,
    erroreLettura: erroreLettura?.message || null,
    guideConEmailAttiva: guide.length,
    guide
  };

  // Iscrizioni push: quante, e per QUALI account. Senza iscrizione nessuna notifica
  // può partire, indipendentemente dal cron. (Letto col client admin: la tabella
  // ha RLS e con la chiave pubblica risulterebbe vuota.)
  try {
    const { data: iscrizioni, error: erroreIscrizioni } = await supabase
      .from('push_subscriptions')
      .select('user_id, created_at');

    if (erroreIscrizioni) {
      risposta.push = { errore: erroreIscrizioni.message };
    } else {
      // Mappa user_id → email, per capire a chi appartengono i dispositivi iscritti
      const mappaUtenti = new Map<string, string>();
      for (let pagina = 1; pagina <= 20; pagina++) {
        const { data: blocco, error: erroreUtenti } = await supabase.auth.admin.listUsers({
          page: pagina,
          perPage: 200
        });
        if (erroreUtenti || !blocco?.users?.length) break;
        for (const u of blocco.users) mappaUtenti.set(u.id, u.email || '(senza email)');
        if (blocco.users.length < 200) break;
      }

      risposta.push = {
        iscrizioni: (iscrizioni || []).length,
        dispositivi: (iscrizioni || []).map((i) => {
          const riga = i as { user_id?: string | null; created_at?: string | null };
          return {
            utente: riga.user_id ? mappaUtenti.get(riga.user_id) || riga.user_id : null,
            dal: riga.created_at || null
          };
        })
      };
    }
  } catch (e) {
    risposta.push = { errore: e instanceof Error ? e.message : 'sconosciuto' };
  }

  if (!resendApiKey) {
    risposta.prova = { esito: 'saltata', motivo: 'RESEND_API_KEY assente' };
    return risposta;
  }

  const resend = new Resend(resendApiKey);
  const quando = new Date(Date.now() + 2 * 60 * 1000).toISOString();
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Autoscuola Toscana//IT',
    'BEGIN:VEVENT',
    'DTSTART:20261120T090000Z',
    'DTEND:20261120T100000Z',
    'SUMMARY:Prova',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const { data, error } = await resend.emails.send({
    from: SENDER_EMAIL,
    to: INDIRIZZO_PROVA,
    subject: 'Prova programmazione promemoria (ignorare)',
    html: '<p>Prova della diagnostica. Se lo ricevi, l\'annullamento non ha funzionato: ignoralo.</p>',
    attachments: [
      { filename: 'prova.ics', content: Buffer.from(ics).toString('base64'), contentType: 'text/calendar' }
    ],
    scheduledAt: quando
  });

  if (error) {
    risposta.prova = {
      esito: 'ERRORE su scheduledAt',
      quando,
      errore: error,
      spiegazione:
        'Resend rifiuta la programmazione per questo account: i promemoria vanno inviati dal cron, non programmati.'
    };
    return risposta;
  }

  let annullamento = 'non tentato';
  if (data?.id) {
    try {
      const cancellata = await resend.emails.cancel(data.id);
      annullamento = cancellata.error ? `errore: ${JSON.stringify(cancellata.error)}` : 'ok';
    } catch (e) {
      annullamento = `eccezione: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  risposta.prova = { esito: 'OK: programmazione accettata da Resend', quando, id: data?.id, annullamento };
  return risposta;
}
