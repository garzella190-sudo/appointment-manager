'use client'; 

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createClient } from '@/utils/supabase/client';
const supabase = createClient();
import { Loader2, Clock, Car, User, ShieldCheck, Trash2, Edit3, ExternalLink, Phone, MessageCircle, Save, Pencil, X, Plus, ChevronDown, Check, CalendarPlus, BellRing } from 'lucide-react';
import { format, addMinutes, parseISO, isAfter, isBefore, startOfDay } from 'date-fns';
import { it } from 'date-fns/locale';
import { Cliente, Istruttore, Veicolo, Patente, StatoAppuntamento } from '@/lib/database.types';
import { cn } from '@/lib/utils';
import { createAppointmentAction, updateAppointmentAction } from '@/actions/appointments';
import { deleteAppointmentAction, cancelAppointmentAction, updateAppointmentNoteAction } from '@/actions/appointment_actions';
import { toggleProntoEsameAction } from '@/actions/clienti';
import { caricaPatentiVisibili } from '@/lib/patenti';
import { useAuth } from '@/hooks/useAuth';
import { GraduationCap, CheckCircle2, Search, Send, FileEdit, RefreshCw, XCircle } from 'lucide-react';
import DatePicker from '@/components/DatePicker';
import Link from 'next/link';
import { ClientAutocomplete } from './ClientAutocomplete';
import { PatentePicker } from './PatentePicker';
import { VehiclePicker } from './VehiclePicker';
import { IstruttorePicker } from './IstruttorePicker';
import { WhatsAppButton } from '../WhatsAppButton';
import { useToast } from '@/hooks/useToast';
import { addToOfflineQueue } from '@/lib/offlineSync';
import { Modal } from '../Modal';
import { SchedaClienteForm } from './SchedaClienteForm';
import { AssignExamSessionModal } from '../modals/AssignExamSessionModal';
import { generateWhatsAppLink } from '@/utils/whatsapp';

import Select from './Select';
import { ConfirmBubble } from '../ConfirmBubble';

interface FormProps {
  onSuccess: () => void;
  onCancel: () => void;
  initialDate?: string;
  initialTime?: string;
  /** Istruttore già scelto (es. click sulla colonna in vista a colonne) */
  initialIstruttoreId?: string;
  appointmentId?: string;
  initialMode?: 'create' | 'edit' | 'view';
  defaultIsImpegno?: boolean;
}

// Fixed Premium Light Aesthetic Tokens
const INPUT_CLS = 'w-full bg-[#F4F4F4] border-transparent rounded-[16px] px-4 outline-none focus:ring-4 focus:ring-blue-500/5 focus:border-blue-400 transition-all text-base h-12 font-semibold text-zinc-900';
const LABEL_CLS = 'text-[11px] font-bold text-zinc-400 uppercase tracking-[0.1em] flex items-center gap-2 ml-1 mb-2';
const VIEW_BLOCK_CLS = 'w-full bg-[#F4F4F4] border-transparent rounded-[16px] px-4 flex items-center h-12 text-base font-semibold text-zinc-900 transition-all cursor-default overflow-hidden';

const TIME_OPTIONS = Array.from({ length: (22 - 8) * 4 + 1 }, (_, i) => {
  const totalMinutes = i * 15;
  const h = Math.floor(totalMinutes / 60) + 8;
  const m = totalMinutes % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
});

/** Patenti che appartengono alla famiglia moto/scooter. */
const MOTO_LICENSES = ['AM', 'A1', 'A2', 'A'];

/**
 * Compatibilità veicolo ↔ patente ↔ cambio richiesto.
 *
 * FONTE DI VERITÀ: `patenti.veicoli_abilitati` (configurata in Gestione).
 * Es. A1 -> Liberty (automatico) + Yamaha 125 (manuale).
 * Solo se la mappa è vuota si ricade sul tipo patente.
 *
 * Regola unica usata da TUTTI i punti di assegnazione (selezione cliente,
 * cambio patente, cambio istruttore, cambio cambio-marcia e tendina veicoli),
 * così le scelte restano coerenti.
 */
const isVehicleCompatible = (
  v: Veicolo,
  patenteTipo: string,
  veicoliAbilitati: string[],
  gearbox: 'manuale' | 'automatico' | string
): boolean => {
  const patenteMoto = MOTO_LICENSES.includes(patenteTipo);
  const veicoloMoto = MOTO_LICENSES.includes(v.tipo_patente);

  // Regola dura: una patente A non può mai guidare un'auto (e un'auto non va con patenti A),
  // qualunque cosa ci sia scritto nella mappa veicoli_abilitati.
  if (patenteMoto !== veicoloMoto) return false;

  const licenzaOk = veicoliAbilitati.length > 0
    ? veicoliAbilitati.includes(v.id)
    : (patenteMoto ? veicoloMoto : v.tipo_patente === patenteTipo);

  const cambioOk = v.cambio_manuale ? gearbox === 'manuale' : gearbox === 'automatico';

  return licenzaOk && cambioOk;
};

/** Ordine di visualizzazione delle categorie moto: prima AM, poi A1, A2, A. */
const MOTO_RANK: Record<string, number> = { AM: 0, A1: 1, A2: 2, A: 3 };

/**
 * Ordina le moto per categoria patente (AM → A1 → A2 → A) e, dentro la stessa
 * categoria, prima le automatiche e poi le meccaniche.
 */
const sortMotoByCategory = (list: Veicolo[]): Veicolo[] =>
  [...list].sort((a, b) => {
    const ra = MOTO_RANK[a.tipo_patente] ?? 9;
    const rb = MOTO_RANK[b.tipo_patente] ?? 9;
    if (ra !== rb) return ra - rb;
    if (a.cambio_manuale !== b.cambio_manuale) return a.cambio_manuale ? 1 : -1;
    return a.nome.localeCompare(b.nome, 'it');
  });

/** Etichetta del veicolo nella tendina: `Nome [AM - Auto]` per le moto. */
const veicoloLabel = (v: Veicolo): string => {
  const nome = (v.nome || '').trim();
  return MOTO_LICENSES.includes(v.tipo_patente)
    ? `${nome} [${v.tipo_patente} - ${v.cambio_manuale ? 'Man' : 'Auto'}]`
    : `${nome} (${v.targa})`;
};

const sortByEnabledOrder = (list: Veicolo[], veicoliAbilitati: string[]): Veicolo[] =>
  veicoliAbilitati.length > 1
    ? [...list].sort((a, b) => veicoliAbilitati.indexOf(a.id) - veicoliAbilitati.indexOf(b.id))
    : list;

/**
 * Veicoli di categoria moto che ogni patente può guidare (copertura legale).
 * Serve SOLO a validare lo storico: una A1 non può guidare un A2, ma una A può guidare A1/A2/AM.
 */
const MOTO_COVERAGE: Record<string, string[]> = {
  AM: ['AM'],
  A1: ['AM', 'A1'],
  A2: ['AM', 'A1', 'A2'],
  A: ['AM', 'A1', 'A2', 'A'],
};

/**
 * Il veicolo usato nell'ultimo appuntamento del cliente è ancora valido come default?
 *
 * Per le MOTO basta che sia una moto LEGALMENTE guidabile con quella patente e con il
 * cambio richiesto: l'istruttore può quindi scegliere un'altra moto della flotta
 * (es. Yamaha 125 per una patente A manuale) e quella scelta viene ricordata per le
 * guide successive dello stesso cliente.
 * Per le AUTO resta la compatibilità piena.
 */
const isStoricoValido = (
  v: Veicolo | null | undefined,
  patenteTipo: string,
  veicoliAbilitati: string[],
  gearbox: 'manuale' | 'automatico' | string
): boolean => {
  if (!v) return false;

  if (MOTO_LICENSES.includes(patenteTipo)) {
    const cambioOk = v.cambio_manuale ? gearbox === 'manuale' : gearbox === 'automatico';
    const copertura = MOTO_COVERAGE[patenteTipo] || MOTO_LICENSES;
    return cambioOk && copertura.includes(v.tipo_patente);
  }

  return isVehicleCompatible(v, patenteTipo, veicoliAbilitati, gearbox);
};


export const AppointmentForm = ({ onSuccess, onCancel, initialDate, initialTime, initialIstruttoreId, appointmentId, initialMode = 'create', defaultIsImpegno = false }: FormProps) => {
  const { role, isAdmin, isSegreteria, istruttoreId, user } = useAuth();
  /**
   * Pulsante "Prova push fra 3 minuti": solo amministratori e l'account di Manuele.
   * Programma una mail 3 minuti avanti; quando Resend la spedisce, il webhook manda
   * la push. Funziona anche se il promemoria è su "Mai" (serve proprio a provare).
   */
  const mayTestPush = Boolean(
    isAdmin || (user?.email || '').toLowerCase() === 'manueleautoscuola@gmail.com'
  );
  const [provaPushInCorso, setProvaPushInCorso] = useState(false);
  const [mode, setMode] = useState<'create' | 'edit' | 'view'>(appointmentId ? initialMode : 'create');
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const { showToast } = useToast();
  const [isExamModalOpen, setIsExamModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Data Options
  const [clienti, setClienti] = useState<Cliente[]>([]);
  const [istruttori, setIstruttori] = useState<Istruttore[]>([]);
  const [veicoli, setVeicoli] = useState<Veicolo[]>([]);
  const [patenti, setPatenti] = useState<Patente[]>([]);

  // Form State
  const [isImpegno, setIsImpegno] = useState(defaultIsImpegno);
  const [nomeImpegno, setNomeImpegno] = useState('');
  /**
   * Promemoria per gli "altri impegni": minuti di preavviso con cui avvisare il
   * proprietario del calendario (push + email). `null` = nessun promemoria.
   * 120 = 2 ore prima, 240 = 4 ore, 720 = 12 ore, 1440 = 1 giorno.
   */
  const [promemoriaImpegno, setPromemoriaImpegno] = useState<number | null>(null);
  const [impegniNames, setImpegniNames] = useState<string[]>([]);
  const [clientiUfficio, setClientiUfficio] = useState<Array<{ id: string; cognome: string; telefono: string | null }>>([]);
  const [showImpegniDropdown, setShowImpegniDropdown] = useState(false);
  const [impegnoInstructorMap, setImpegnoInstructorMap] = useState<Record<string, string[]>>({});
  const impegniDropdownRef = useRef<HTMLDivElement>(null);

  // Click outside to close impegni dropdown
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (impegniDropdownRef.current && !impegniDropdownRef.current.contains(event.target as Node)) {
        setShowImpegniDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const [form, setForm] = useState({
    cliente_id: '',
    istruttore_id: '',
    veicolo_id: '',
    data: initialDate || new Date().toISOString().split('T')[0],
    ora: initialTime || '09:00',
    durata: initialTime ? 30 : 60,
    patente_id: '',
    cambio: 'manuale' as 'manuale' | 'automatico',
    note: '',
    stato: 'programmato' as StatoAppuntamento,
  });
  
  const [sendEmail, setSendEmail] = useState(true);
  const [sendWhatsApp, setSendWhatsApp] = useState(false);
  const [emailFallback, setEmailFallback] = useState('');
  const [selectedCliente, setSelectedCliente] = useState<Cliente | null>(null);
  const [selectedIstruttore, setSelectedIstruttore] = useState<Istruttore | null>(null);
  const [selectedVeicolo, setSelectedVeicolo] = useState<Veicolo | null>(null);
  
  const [durationMode, setDurationMode] = useState<'30' | '60' | 'custom'>(initialTime ? '30' : '60');
  const [serverError, setServerError] = useState<string | null>(null);
  const [addingCliente, setAddingCliente] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [availableSlots, setAvailableSlots] = useState<{ instructor_ids: string[], vehicle_ids: string[], busy_client_ids: string[] }>({ 
    instructor_ids: [], 
    vehicle_ids: [],
    busy_client_ids: []
  });
  const [isUpdatingNote, setIsUpdatingNote] = useState(false);
  const [isEditingNote, setIsEditingNote] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  // Auto-resize notes
  useEffect(() => {
    if (noteRef.current) {
      noteRef.current.style.height = 'auto';
      noteRef.current.style.height = `${noteRef.current.scrollHeight}px`;
    }
  }, [form.note]);

  useEffect(() => {
    async function loadData() {
      setFetching(true);
      try {
        // Auto-migrazione silente dei record storici al nuovo standard 'DEFAULT'
        try {
          const { data: ufficioClienti } = await supabase
            .from('clienti')
            .select('id, cognome, telefono')
            .eq('nome', 'UFFICIO');
            
          if (ufficioClienti) {
            const defaultNames = ['FERIE', 'QUIZ B', 'ESAME', 'TEORIA B', 'TEST IMPEGNO'];
            const clientsToUpdate = ufficioClienti.filter((c: any) => {
              if (!c.telefono) return false;
              const cleanPhone = c.telefono.replace(/^\+39/, '').trim();
              return defaultNames.includes(c.cognome.toUpperCase()) && cleanPhone !== 'DEFAULT';
            });
            
            if (clientsToUpdate.length > 0) {
              await Promise.all(clientsToUpdate.map((c: any) => 
                supabase.from('clienti').update({ telefono: 'DEFAULT' }).eq('id', c.id)
              ));
            }
          }
        } catch (err) {
          console.error("Errore durante la migrazione silenziosa in AppointmentForm:", err);
        }

        const [cRes, iRes, vRes, patentiAttive, impRes, apptImpRes] = await Promise.all([
          supabase.from('clienti').select('*, sessioni_esame(data)').neq('nome', 'UFFICIO').order('cognome'),
          supabase.from('istruttori').select('*').order('cognome'),
          supabase.from('veicoli').select('*').order('nome'),
          // Filtro `nascosta` in JS: con la colonna NULL la query non trovava nulla
          caricaPatentiVisibili(supabase),
          supabase.from('clienti').select('id, cognome, telefono').eq('nome', 'UFFICIO'),
          supabase.from('appuntamenti').select('istruttore_id, clienti!inner(cognome, telefono)').eq('clienti.nome', 'UFFICIO')
        ]);

        // Save detailed office clients list
        setClientiUfficio(impRes.data ?? []);

        // Extract unique impegno names
        const uniqueNames = Array.from(new Set((impRes.data ?? []).map((c: {cognome: string}) => c.cognome))).filter(Boolean).sort() as string[];
        setImpegniNames(uniqueNames);

        // Extract commitment names to instructor mapping
        const map: Record<string, Set<string>> = {};
        if (apptImpRes.data) {
          (apptImpRes.data as any[]).forEach((appt: any) => {
            const instrId = appt.istruttore_id;
            const name = appt.clienti?.cognome;
            if (instrId && name) {
              if (!map[instrId]) {
                map[instrId] = new Set<string>();
              }
              map[instrId].add(name);
            }
          });
        }
        const finalMap: Record<string, string[]> = {};
        Object.keys(map).forEach(key => {
          finalMap[key] = Array.from(map[key]);
        });
        setImpegnoInstructorMap(finalMap);

        // Filter active clients: not archived and no past exam
        const today = startOfDay(new Date());
        const sortedClienti = (cRes.data ?? []).filter((c: any) => {
           if (c.id === appointmentId) return true; // Keep current client if editing
           if (c.archiviato) return false;
           
           const examDate = c.sessioni_esame?.data ? startOfDay(parseISO(c.sessioni_esame.data)) : null;
           const isPast = examDate && isBefore(examDate, today);
           return !isPast;
        });
        const sortedIstruttori = iRes.data ?? [];
        const sortedVeicoli = vRes.data ?? [];
        const sortedPatenti = patentiAttive;

        setClienti(sortedClienti);
        setIstruttori(sortedIstruttori);
        setVeicoli(sortedVeicoli);
        setPatenti(sortedPatenti);

        if (appointmentId) {
          const { data, error } = await supabase.from('appuntamenti').select('*').eq('id', appointmentId).single();
          const apt = data as (Record<string, any> & { inizio: string; durata: number; stato: string; cambio: string; cliente_id: string; istruttore_id: string; veicolo_id: string; note: string; patente_id: string });
          if (apt && !error) {
            const dateObj = new Date(apt.inizio);
            const duration = apt.durata || 60;
            const clienteCaricato = (sortedClienti as Cliente[]).find((c: Cliente) => c.id === apt.cliente_id) || null;
            const veicoloCaricato = (sortedVeicoli as Veicolo[]).find((v: Veicolo) => v.id === apt.veicolo_id) || null;
            // `appuntamenti` NON ha una colonna "cambio": il dato vero è il cambio del mezzo usato,
            // altrimenti la preferenza del cliente. Senza questo il dettaglio mostrava sempre
            // "Manuale" accanto a una moto automatica (es. Buster [AM - Auto]).
            const cambioReale: 'manuale' | 'automatico' = veicoloCaricato
              ? (veicoloCaricato.cambio_manuale ? 'manuale' : 'automatico')
              : ((clienteCaricato?.preferenza_cambio as 'manuale' | 'automatico') || 'manuale');
            setForm({
              cliente_id: apt.cliente_id || '',
              istruttore_id: apt.istruttore_id || '',
              veicolo_id: apt.veicolo_id || '',
              data: dateObj.toISOString().split('T')[0],
              ora: format(dateObj, 'HH:mm'),
              durata: duration,
              patente_id: apt.patente_id || '', 
              cambio: cambioReale, 
              note: apt.note || '',
              stato: (apt.stato as StatoAppuntamento) || 'programmato',
            });
            if (duration === 30) setDurationMode('30');
            else if (duration === 60) setDurationMode('60');
            else setDurationMode('custom');
            
            if (apt.cliente_id) {
              // Gli impegni usano un cliente fittizio "UFFICIO", che è ESCLUSO dalla lista
              // dei clienti caricata sopra: senza questo recupero il dettaglio di un impegno
              // si apriva come "Guida cliente" e non mostrava il blocco PROMEMORIA.
              let clientePerTipo = clienteCaricato;
              if (!clientePerTipo) {
                const { data: clienteUff } = await supabase
                  .from('clienti')
                  .select('id, nome, cognome, telefono, preferenza_cambio, patente_richiesta_id')
                  .eq('id', apt.cliente_id)
                  .maybeSingle();
                clientePerTipo = (clienteUff as unknown as Cliente) ?? null;
              }

              if (clientePerTipo?.nome === 'UFFICIO') {
                setIsImpegno(true);
                setNomeImpegno(clientePerTipo.cognome);
                // Preavviso del promemoria già impostato su questo impegno
                setPromemoriaImpegno(
                  typeof apt.promemoria_minuti === 'number' ? apt.promemoria_minuti : null
                );
              }
              setSelectedCliente(clientePerTipo);
            }
            setSelectedIstruttore((sortedIstruttori as Istruttore[]).find((i: Istruttore) => i.id === apt.istruttore_id) || null);
            setSelectedVeicolo(veicoloCaricato);
          }
        } else {
          // New appointment: auto-fill from logged-in user's instructor association
          try {
            const browserSupabase = createClient();
            const { data: { user } } = await browserSupabase.auth.getUser();
            // Priorità: colonna cliccata nel calendario (es. "Manuele Garzella - 15:00")
            // > profilo istruttore dell'utente loggato.
            // Vale per QUALUNQUE ruolo collegato a un istruttore (anche Admin/AdminDev):
            // se Manuele crea una guida, l'istruttore è Manuele; se la crea Francesco è
            // Francesco. La segreteria, che non è collegata a un istruttore, sceglie a mano.
            // `istruttoreId` (da useAuth) è ricavato anche da email/nome quando i metadata
            // non hanno `istruttore_id`; `user` resta come rete di sicurezza.
            const linkedInstrId = istruttoreId || user?.user_metadata?.istruttore_id;
            const instrIdDaApplicare = initialIstruttoreId || linkedInstrId;
            if (instrIdDaApplicare) {
              const instr = (sortedIstruttori as Istruttore[]).find((i: Istruttore) => i.id === instrIdDaApplicare);
              if (instr) {
                setSelectedIstruttore(instr);
                // Auto-select instructor's default vehicle (for patente B)
                const instrVehicleId = instr.veicolo_id;
                if (instrVehicleId) {
                  const veh = (sortedVeicoli as Veicolo[]).find((v: Veicolo) => v.id === instrVehicleId);
                  if (veh) {
                    setSelectedVeicolo(veh);
                    setForm(prev => ({ ...prev, istruttore_id: instrIdDaApplicare, veicolo_id: instrVehicleId }));
                  } else {
                    setForm(prev => ({ ...prev, istruttore_id: instrIdDaApplicare }));
                  }
                } else {
                  setForm(prev => ({ ...prev, istruttore_id: instrIdDaApplicare }));
                }
              }
            }
          } catch {
            // Session not available, skip auto-fill
          }
          
          // Auto-fill memory dates if not provided by calendar explicit click
          const memoryDate = localStorage.getItem('lastApptDate');
          const memoryTime = localStorage.getItem('lastApptTime');
          if (!initialDate && memoryDate) {
            setForm(prev => ({ ...prev, data: memoryDate }));
          }
          if (!initialTime && memoryTime) {
            setForm(prev => ({ ...prev, ora: memoryTime }));
          }
        }
      } catch {
        // Ignored
      } finally {
        setFetching(false);
      }
    }
    loadData();
  }, [appointmentId]);

  // Fetch Available Slots whenever time/duration changes
  useEffect(() => {
    async function checkAvailability() {
      if (!form.data || !form.ora) return;
      
      const startDate = new Date(`${form.data}T${form.ora}`);
      if (isNaN(startDate.getTime())) return;
      
      const startISO = startDate.toISOString();
      const endISO = new Date(startDate.getTime() + form.durata * 60000).toISOString();

      try {
        // Query appuntamenti directly for overlaps
        const { data: overlapping } = await supabase
          .from('appuntamenti')
          .select('istruttore_id, veicolo_id, cliente_id')
          
          .neq('id', appointmentId || '00000000-0000-0000-0000-000000000000')
          .neq('stato', 'annullato')
          .lt('inizio', endISO)
          .gt('fine', startISO);

        const busyInstructors = overlapping?.map((a: any) => a.istruttore_id).filter(Boolean) as string[] || [];
        const busyVehicles = overlapping?.map((a: any) => a.veicolo_id).filter(Boolean) as string[] || [];
        const busyClients = overlapping?.map((a: any) => a.cliente_id).filter(Boolean) as string[] || [];

        // If a client is busy, they shouldn't be selectable, but we handle that at validation time.
        // For instructors and vehicles:
        const nextInstructorIds = istruttori.map(i => i.id).filter(id => !busyInstructors.includes(id));
        const nextVehicleIds = veicoli.map(v => v.id).filter(id => !busyVehicles.includes(id));

        setAvailableSlots(prev => {
          const isSameI = prev.instructor_ids.slice().sort().join(',') === nextInstructorIds.slice().sort().join(',');
          const isSameV = prev.vehicle_ids.slice().sort().join(',') === nextVehicleIds.slice().sort().join(',');
          const isSameC = (prev.busy_client_ids || []).slice().sort().join(',') === busyClients.slice().sort().join(',');
          
          if (isSameI && isSameV && isSameC) return prev;
          return { instructor_ids: nextInstructorIds, vehicle_ids: nextVehicleIds, busy_client_ids: busyClients };
        });
      } catch (err) {
        console.error('Error checking availability:', err);
      }
    }

    if (!fetching) {
      checkAvailability();
    }
  }, [form.data, form.ora, form.durata, fetching, istruttori, veicoli, appointmentId]);

  const handleClienteChange = async (cliente: Cliente) => {
    setSelectedCliente(cliente);
    
    // Base updates from client profile
    const updates: Partial<typeof form> = { 
      cliente_id: cliente.id,
      cambio: cliente.preferenza_cambio || 'manuale'
    };

    // Set License type if specified in client profile
    let currentPatenteTipo = 'B';
    if (cliente.patente_richiesta_id) {
      updates.patente_id = cliente.patente_richiesta_id;
      const pat = patenti.find(p => p.id === cliente.patente_richiesta_id);
      if (pat) {
        currentPatenteTipo = pat.tipo;
        // In modifica la durata già scelta resta com'è (vedi handlePatenteChange)
        if (!appointmentId) {
          const isMotoPatente = ['AM', 'A1', 'A2', 'A'].includes(pat.tipo);
          const defaultDuration = isMotoPatente ? 60 : (initialTime ? 30 : (pat.durata_default || 60));
          updates.durata = defaultDuration;
          if (defaultDuration === 30) setDurationMode('30');
          else if (defaultDuration === 60) setDurationMode('60');
          else setDurationMode('custom');
        }
      }
    }

    // Contesto di compatibilità (usato da tutte le priorità sotto)
    const patenteCorrente = patenti.find(p => p.id === updates.patente_id);
    const veicoliAbilitatiCorrente = patenteCorrente?.veicoli_abilitati ?? [];
    const cambioRichiesto = (updates.cambio || 'manuale') as 'manuale' | 'automatico';

    /**
     * Risolve il veicolo da assegnare.
     * Usa il veicolo preferito solo se compatibile con patente + cambio;
     * altrimenti il primo compatibile, privilegiando quelli liberi nello slot
     * e l'ordine configurato in Gestione (es. A1 automatico → Liberty).
     */
    const migliorVeicoloCompatibile = (preferito?: Veicolo | null): Veicolo | null => {
      if (preferito && isVehicleCompatible(preferito, currentPatenteTipo, veicoliAbilitatiCorrente, cambioRichiesto)) {
        return preferito;
      }
      const compatibili = veicoli.filter(v =>
        isVehicleCompatible(v, currentPatenteTipo, veicoliAbilitatiCorrente, cambioRichiesto)
      );
      const libero = (v: Veicolo) => (availableSlots?.vehicle_ids || []).includes(v.id);
      const ordinati = sortByEnabledOrder(compatibili, veicoliAbilitatiCorrente)
        .sort((a, b) => (libero(b) ? 1 : 0) - (libero(a) ? 1 : 0));
      return ordinati[0] ?? null;
    };

    // ─── PRIORITY 1: storico del cliente (istruttore + veicolo dell'ultimo appuntamento) ───
    let instrStorico: Istruttore | null = null;
    let veicoloRicordato: Veicolo | null = null;
    try {
      const { data: ultimi } = await supabase
        .from('appuntamenti')
        .select('istruttore_id, veicolo_id, data')
        .eq('cliente_id', cliente.id)
        .neq('stato', 'annullato')
        .order('data', { ascending: false })
        .limit(12);

      const lista = (ultimi || []) as { istruttore_id: string | null; veicolo_id: string | null; data: string }[];

      // Ultimo istruttore noto (anche se le guide più recenti non ne hanno uno)
      const conIstruttore = lista.find(a => a.istruttore_id);
      if (conIstruttore?.istruttore_id) {
        instrStorico = istruttori.find(i => i.id === conIstruttore.istruttore_id) ?? null;
      }

      // Ultimo veicolo assegnato: è la memoria della scelta fatta dall'istruttore.
      // Se l'appuntamento più recente è senza veicolo si guarda a quello precedente.
      const conVeicolo = lista.find(a => a.veicolo_id);
      if (conVeicolo?.veicolo_id) {
        const v = veicoli.find(x => x.id === conVeicolo.veicolo_id) ?? null;
        // Valido = guidabile con la patente del cliente e con lo stesso tipo di cambio.
        // Per le moto può essere anche di categoria diversa (es. Yamaha 125 per una A manuale).
        if (v && isStoricoValido(v, currentPatenteTipo, veicoliAbilitatiCorrente, cambioRichiesto)) {
          veicoloRicordato = v;
        }
      }
    } catch {
      // Nessuno storico: si prosegue con le altre priorità
    }

    // ─── PRIORITY 2: profilo utente — istruttore collegato alla sessione ───
    // Vale per QUALUNQUE ruolo collegato a un istruttore (istruttore, Admin, AdminDev):
    // chi crea una guida la crea sul proprio calendario (Manuele→Manuele, Francesco→Francesco).
    // Chi non è collegato a un istruttore (segreteria) trova il campo vuoto e sceglie a mano.
    let instrProfilo: Istruttore | null = null;
    try {
      const browserSupabase = createClient();
      const { data: { user } } = await browserSupabase.auth.getUser();
      const linkedInstrId = istruttoreId || user?.user_metadata?.istruttore_id;
      if (linkedInstrId) {
        instrProfilo = istruttori.find(i => i.id === linkedInstrId) ?? null;
      }
    } catch {
      // Sessione non disponibile
    }

    // ─── PRIORITY 3: primo istruttore abilitato per la patente ───
    const instrAbilitato = (instrStorico || instrProfilo)
      ? null
      : (istruttori.find(i => i.patenti_abilitate && i.patenti_abilitate.includes(currentPatenteTipo as any)) ?? null);

    // L'istruttore collegato all'account ha la precedenza (si assegna lui la guida).
    // Chi non è collegato a un istruttore non riceve preassegnazione: campo vuoto.
    // Eccezione: se un istruttore è già scelto (colonna del calendario o scelta manuale)
    // non va mai sovrascritto.
    const instrGiaScelto =
      (form.istruttore_id ? (istruttori.find(i => i.id === form.istruttore_id) ?? null) : null) ??
      (initialIstruttoreId ? (istruttori.find(i => i.id === initialIstruttoreId) ?? null) : null);

    const istruttoreFinale = instrGiaScelto
      ? instrGiaScelto
      : (instrProfilo ?? instrStorico ?? instrAbilitato ?? null);

    // ─── Veicolo: 1) memoria del cliente  2) default dell'istruttore  3) primo compatibile ───
    const veicoloDefaultIstruttore = istruttoreFinale?.veicolo_id
      ? (veicoli.find(v => v.id === istruttoreFinale.veicolo_id) ?? null)
      : null;

    const veicoloFinale: Veicolo | null =
      veicoloRicordato ?? migliorVeicoloCompatibile(veicoloDefaultIstruttore);

    setSelectedIstruttore(istruttoreFinale);
    setSelectedVeicolo(veicoloFinale);
    setForm(prev => ({
      ...prev,
      ...updates,
      istruttore_id: istruttoreFinale?.id ?? '',
      veicolo_id: veicoloFinale?.id ?? '',
    }));
  };

  /**
   * Veicolo compatibile con patente + cambio richiesto.
   *
   * FONTE DI VERITÀ: `patenti.veicoli_abilitati` (configurata in Gestione).
   * Es. A1 -> Liberty (automatico) + Yamaha 125 (manuale); A2 -> Beverly (automatico) + Suzuki 500 (manuale).
   * Solo se la mappa è vuota si ricade sul tipo patente (comportamento storico).
   *
   * Così una patente A1 con cambio automatico ottiene SEMPRE il Liberty e non un
   * veicolo automatico di altra categoria (AM/A2).
   */
  const findCompatibleVehicle = (
    patId: string, 
    gearbox: 'manuale' | 'automatico', 
    instructor: Istruttore | null
  ): Veicolo | null => {
    const pat = patenti.find(p => p.id === patId);
    const patenteTipo = pat ? pat.tipo : 'B';
    const abilitati: string[] = pat?.veicoli_abilitati ?? [];

    const isCompatible = (v: Veicolo) =>
      // MOTO: vale la copertura legale (una A può guidare AM/A1/A2/A) + il cambio richiesto,
      // non la lista `veicoli_abilitati` pensata per le auto. Così, cambiando il tipo cambio,
      // la moto viene riassegnata davvero (es. manuale → Buster/Liberty automatiche).
      MOTO_LICENSES.includes(patenteTipo)
        ? isStoricoValido(v, patenteTipo, abilitati, gearbox)
        : isVehicleCompatible(v, patenteTipo, abilitati, gearbox);

    // Rispetta l'ordine curato in Gestione (es. Liberty prima di Yamaha per A1)
    const inEnabledOrder = (list: Veicolo[]) => sortByEnabledOrder(list, abilitati);

    // 1. Prioritize instructor's default vehicle if compatible
    if (instructor?.veicolo_id) {
      const defaultVeh = veicoli.find(v => v.id === instructor.veicolo_id);
      if (defaultVeh && isCompatible(defaultVeh)) {
        return defaultVeh;
      }
    }

    // 2. Keep the currently selected vehicle if it is compatible
    if (selectedVeicolo && isCompatible(selectedVeicolo)) {
      return selectedVeicolo;
    }

    // 3. Find first compatible vehicle from available (non-busy) vehicles
    const availableCompatible = inEnabledOrder(
      veicoli.filter(v => (availableSlots?.vehicle_ids || []).includes(v.id) && isCompatible(v))
    );
    if (availableCompatible.length > 0) {
      return availableCompatible[0];
    }

    // 4. Find first compatible vehicle globally (fallback)
    const globalCompatible = inEnabledOrder(veicoli.filter(isCompatible));
    if (globalCompatible.length > 0) {
      return globalCompatible[0];
    }

    return null;
  };

  const handlePatenteChange = (patId: string) => {
    const pat = patenti.find(p => p.id === patId);
    let duration = form.durata;
    /*
     * Modifica di un appuntamento esistente: la durata NON si tocca.
     * Prima, cambiando cliente o patente, la durata tornava al valore di default
     * (30 minuti) e la guida allungata a 1 ora veniva risalvata da 30 minuti —
     * così cliente e promemoria restavano con la durata sbagliata.
     */
    if (pat && !appointmentId) {
      const isMotoPatente = ['AM', 'A1', 'A2', 'A'].includes(pat.tipo);
      duration = isMotoPatente ? 60 : (initialTime ? 30 : (pat.durata_default || 60));
      if (duration === 30) setDurationMode('30');
      else if (duration === 60) setDurationMode('60');
      else setDurationMode('custom');
    }
    const veh = findCompatibleVehicle(patId, form.cambio, selectedIstruttore);
    setSelectedVeicolo(veh);
    setForm(prev => ({ 
      ...prev, 
      patente_id: patId, 
      durata: duration, 
      veicolo_id: veh ? veh.id : '' 
    }));
  };

  const handleIstruttoreChange = (instrId: string) => {
    const instr = istruttori.find(i => i.id === instrId);
    setSelectedIstruttore(instr || null);
    if (!instr) {
      setSelectedVeicolo(null);
      setForm(prev => ({ ...prev, istruttore_id: '', veicolo_id: '' }));
      return;
    }
    
    const veh = findCompatibleVehicle(form.patente_id, form.cambio, instr);
    setSelectedVeicolo(veh);
    setForm(prev => ({ 
      ...prev, 
      istruttore_id: instrId, 
      veicolo_id: veh ? veh.id : '' 
    }));
  };

  const handleCambioChange = (newCambio: 'manuale' | 'automatico') => {
    const trovato = findCompatibleVehicle(form.patente_id, newCambio, selectedIstruttore);
    // Solo mezzi DAVVERO liberi nello slot: se il fallback pesca un veicolo occupato
    // meglio lasciare il campo vuoto (e mostrare l'avviso) che creare un conflitto.
    const veh = trovato && availableSlots.vehicle_ids.includes(trovato.id) ? trovato : null;
    setSelectedVeicolo(veh);
    setForm(prev => ({ 
      ...prev, 
      cambio: newCambio, 
      veicolo_id: veh ? veh.id : '' 
    }));
  };

  const executeDeleteImpegnoName = async (name: string, id?: string) => {
    try {
      let clientId = id;
      
      if (!clientId) {
        const { data: matchedClients, error: findError } = await supabase
          .from('clienti')
          .select('id')
          .eq('nome', 'UFFICIO')
          .eq('cognome', name.toUpperCase());
          
        if (findError || !matchedClients || matchedClients.length === 0) {
          showToast("Impossibile trovare l'impegno da eliminare.", "error");
          return;
        }
        clientId = matchedClients[0].id;
      }
      
      const { count, error: countError } = await supabase
        .from('appuntamenti')
        .select('*', { count: 'exact', head: true })
        .eq('cliente_id', clientId);
        
      if (countError) {
        showToast("Errore durante la verifica dell'utilizzo.", "error");
        return;
      }
      
      if (count && count > 0) {
        showToast("Questo impegno è attualmente in uso in agenda e non può essere eliminato.", "info");
        return;
      }
      
      const { error: deleteError } = await supabase
        .from('clienti')
        .delete()
        .eq('id', clientId);
        
      if (deleteError) {
        showToast("Errore durante l'eliminazione dell'impegno: " + deleteError.message, "error");
        return;
      }
      
      setImpegniNames(prev => prev.filter(n => n !== name));
      showToast(`Impegno "${name}" eliminato con successo!`, "success");
    } catch (err: any) {
      showToast("Errore imprevisto: " + err.message, "error");
    }
  };

  const currentPatenteTipo = useMemo(() => {
    const p = patenti.find(p => p.id === form.patente_id);
    return p ? p.tipo : 'B';
  }, [form.patente_id, patenti]);

  const isMoto = useMemo(() => {
    return ['AM', 'A1', 'A2', 'A'].includes(currentPatenteTipo);
  }, [currentPatenteTipo]);

  const availableVeicoli = useMemo(() => {
    const pat = patenti.find(p => p.id === form.patente_id);
    const abilitati: string[] = pat?.veicoli_abilitati ?? [];
    const isMotoPatente = MOTO_LICENSES.includes(currentPatenteTipo);

    // Base: veicoli liberi nello slot
    const liberi = veicoli.filter(v => availableSlots.vehicle_ids.includes(v.id));

    if (isMotoPatente) {
      // Patente A (qualsiasi categoria): SOLO motoveicoli — le auto non compaiono mai.
      // Il TIPO CAMBIO selezionato è vincolante: si vedono solo le moto con quel cambio
      // (un cliente con patente automatica non può ricevere una moto meccanica).
      // Raggruppate per categoria: AM → A1 → A2 → A, dentro la categoria prima le automatiche.
      const moto = liberi.filter(v =>
        MOTO_LICENSES.includes(v.tipo_patente) &&
        (form.cambio === 'manuale' ? v.cambio_manuale : !v.cambio_manuale)
      );
      return sortMotoByCategory(moto);
    }

    // Auto: solo veicoli compatibili con patente e cambio
    let list = liberi.filter(v => isVehicleCompatible(v, currentPatenteTipo, abilitati, form.cambio));

    // Mantiene visibile il veicolo già assegnato (es. modifica di un appuntamento esistente)
    if (form.veicolo_id && !list.some(v => v.id === form.veicolo_id)) {
      const corrente = veicoli.find(v => v.id === form.veicolo_id);
      if (corrente) list = [corrente, ...list];
    }

    list = sortByEnabledOrder(list, abilitati);

    if (!selectedIstruttore) return list;

    // Veicolo di default dell'istruttore in cima
    const instrDefaultId = selectedIstruttore.veicolo_id;
    return [...list].sort((a, b) => {
      if (a.id === instrDefaultId) return -1;
      if (b.id === instrDefaultId) return 1;
      return 0;
    });
  }, [veicoli, selectedIstruttore, availableSlots.vehicle_ids, currentPatenteTipo, patenti, form.patente_id, form.cambio, form.veicolo_id]);

  const oraFine = useMemo(() => {
    if (!form.ora || isNaN(form.durata)) return '--:--';
    try {
      const [hours, minutes] = form.ora.split(':').map(Number);
      const date = new Date();
      date.setHours(hours, minutes, 0, 0);
      return format(addMinutes(date, form.durata), 'HH:mm');
    } catch {
      return '--:--';
    }
  }, [form.ora, form.durata]);
  
  const dropdownItems = useMemo(() => {
    const targetInstrId = form.istruttore_id || istruttoreId;
    const searchString = nomeImpegno.trim().toLowerCase();
    
    // Filter base list of all unique names
    const filteredBase = searchString 
      ? impegniNames.filter(name => name.toLowerCase().includes(searchString))
      : impegniNames;
      
    // Set of instructor IDs for verification
    const instructorIdsSet = new Set(istruttori.map(i => i.id));
    
    // Grouping structure
    const defaults: Array<{ name: string; id?: string }> = [];
    const groupedByInstructor: Record<string, Array<{ name: string; id?: string }>> = {}; // instructorId -> array of commitments
    const uncategorized: Array<{ name: string; id?: string }> = [];

    // Initialize arrays for all instructors
    istruttori.forEach(inst => {
      groupedByInstructor[inst.id] = [];
    });

    filteredBase.forEach(name => {
      const nameUpper = name.toUpperCase();
      
      // Find all client records for this name
      const clients = clientiUfficio.filter(c => c.cognome.toUpperCase() === nameUpper);
      
      // 1. Is it DEFAULT?
      const defaultClient = clients.find(c => {
        if (!c.telefono) return false;
        const cleanPhone = c.telefono.replace(/^\+39/, '').trim();
        return cleanPhone === 'DEFAULT';
      });
      if (defaultClient) {
        defaults.push({ name, id: defaultClient.id });
        return;
      }
      
      // 2. Does it have a specific instructor ID as owner in clienti table?
      const ownerClient = clients.find(c => {
        if (!c.telefono) return false;
        const cleanPhone = c.telefono.replace(/^\+39/, '').trim();
        if (cleanPhone.length < 5) return false;
        return Array.from(instructorIdsSet).some(id => id.startsWith(cleanPhone));
      });
      
      if (ownerClient && ownerClient.telefono) {
        const cleanPhone = ownerClient.telefono.replace(/^\+39/, '').trim();
        const fullOwnerId = Array.from(instructorIdsSet).find(id => id.startsWith(cleanPhone));
        if (fullOwnerId) {
          groupedByInstructor[fullOwnerId].push({ name, id: ownerClient.id });
          return;
        }
      }
      
      // 3. Fallback: check who has used this commitment in appointments
      let foundOwner = false;
      for (const instId of Object.keys(impegnoInstructorMap)) {
        const hasUsed = impegnoInstructorMap[instId]?.some(n => n.toUpperCase() === nameUpper);
        if (hasUsed) {
          // Find any client record we can use for ID
          const anyClient = clients.length > 0 ? clients[0] : undefined;
          groupedByInstructor[instId].push({ name, id: anyClient?.id });
          foundOwner = true;
          break; // Assign to the first instructor who used it
        }
      }
      
      if (!foundOwner) {
        const anyClient = clients.length > 0 ? clients[0] : undefined;
        uncategorized.push({ name, id: anyClient?.id });
      }
    });

    const items: Array<
      | { type: 'header'; label: string } 
      | { type: 'commitment'; name: string; id?: string; isMine: boolean }
    > = [];
    
    // 1. Add Default FIRST at the very top!
    if (defaults.length > 0) {
      items.push({ type: 'header', label: '---- Default ----' });
      defaults.forEach(item => {
        items.push({ type: 'commitment', name: item.name, id: item.id, isMine: false });
      });
    }

    // 2. Add target instructor's commitments only
    const targetInst = istruttori.find(inst => inst.id === targetInstrId);
    if (targetInst) {
      const list = groupedByInstructor[targetInst.id] || [];
      if (list.length > 0) {
        items.push({ type: 'header', label: `---- ${targetInst.nome} ${targetInst.cognome} ----` });
        list.forEach(item => {
          items.push({ type: 'commitment', name: item.name, id: item.id, isMine: true });
        });
      }
    }
    
    // 3. Add uncategorized (general commitments)
    if (uncategorized.length > 0) {
      items.push({ type: 'header', label: '---- Altri ----' });
      uncategorized.forEach(item => {
        items.push({ type: 'commitment', name: item.name, id: item.id, isMine: false });
      });
    }
    
    return items;
  }, [impegniNames, nomeImpegno, form.istruttore_id, istruttoreId, impegnoInstructorMap, istruttori, clientiUfficio]);

  const handleHoraFineChange = (newFine: string) => {
    try {
      const [startH, startM] = form.ora.split(':').map(Number);
      const [endH, endM] = newFine.split(':').map(Number);
      
      const start = new Date();
      start.setHours(startH, startM, 0, 0);
      
      const end = new Date();
      end.setHours(endH, endM, 0, 0);
      
      let diff = (end.getTime() - start.getTime()) / 1000 / 60;
      if (diff < 0) diff += 24 * 60; 
      
      setForm(prev => ({ ...prev, durata: diff }));
      if (diff === 30) setDurationMode('30');
      else if (diff === 60) setDurationMode('60');
      else setDurationMode('custom');
    } catch (err) {
      console.error(err);
    }
  };

  const isCompleted = useMemo(() => {
    if (form.stato === 'annullato') return false;
    try {
      const now = new Date();
      const endDateTime = addMinutes(new Date(`${form.data}T${form.ora}`), form.durata);
      return isAfter(now, endDateTime);
    } catch {
      return false;
    }
  }, [form.data, form.ora, form.durata, form.stato]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isImpegno && !form.cliente_id) return alert('Seleziona un cliente');
    if (isImpegno && !nomeImpegno.trim()) return alert('Inserisci il nome dell\'impegno');
    if (!isImpegno && !form.veicolo_id) {
      return alert('Assegna un veicolo: non è possibile salvare un appuntamento senza veicolo.');
    }
    if (!form.istruttore_id) return alert('Seleziona un istruttore');
    
    // Strict overlap validation before submitting
    if (!availableSlots.instructor_ids.includes(form.istruttore_id)) {
      return alert("L'istruttore è già impegnato in questo orario.");
    }
    if (!isImpegno && form.veicolo_id && !availableSlots.vehicle_ids.includes(form.veicolo_id)) {
      return alert("Il veicolo è già in uso in questo orario.");
    }
    if (!isImpegno && form.cliente_id && availableSlots.busy_client_ids.includes(form.cliente_id)) {
      return alert("Il cliente ha già un'altra guida in questo orario.");
    }
    
    setLoading(true);
    setServerError(null);
    try {
      const startISO = new Date(`${form.data}T${form.ora}`).toISOString();
      const finalClienteId = isImpegno ? null : form.cliente_id;
      const payload: any = {
        cliente_id: finalClienteId,
        is_impegno: isImpegno,
        nome_impegno: isImpegno ? nomeImpegno : null,
        istruttore_id: form.istruttore_id,
        veicolo_id: isImpegno ? null : (form.veicolo_id || null),
        data: startISO,
        data_solo: form.data,
        durata: form.durata,
        stato: form.stato,
        note: form.note || null,
        patente_id: isImpegno ? null : (form.patente_id || null),
        importo: null,
        send_email: sendEmail && !isImpegno,
        send_whatsapp: !isImpegno,
        email_fallback: emailFallback || null,
        preferenza_cambio: isImpegno ? null : form.cambio,
        // Promemoria al proprietario del calendario: solo per gli "altri impegni"
        promemoria_minuti: isImpegno ? promemoriaImpegno : null,
      };

      if (!navigator.onLine) {
        // Modalità OFFLINE
        await addToOfflineQueue('appuntamento', appointmentId ? 'update' : 'create', {
          ...(appointmentId ? { id: appointmentId, data: payload } : payload)
        });
        
        showToast('Sei offline. Le modifiche sono state salvate e verranno sincronizzate appena tornerà la connessione.', 'info');
        setLoading(false);
        onSuccess?.();
        return;
      }

      const result = appointmentId ? await updateAppointmentAction(appointmentId, payload) : await createAppointmentAction(payload);
      
      if (result && result.error) {
        showToast(result.error, 'error');
        setServerError(result.error);
        setLoading(false);
        return;
      }
      
      let successMsg = appointmentId ? 'Appuntamento aggiornato!' : 'Appuntamento creato!';
      if (result.notificationSent) {
        successMsg += ' ✉️ Email inviata.';
        showToast(successMsg, 'success');
      } else if (result.emailError) {
        showToast(successMsg, 'success');
        showToast(`Attenzione: ${result.emailError}`, 'info');
      } else {
        showToast(successMsg, 'success');
      }

      // Fascia occupata da una seduta d'esame: la guida è stata creata lo stesso
      // (prevale), ma l'utente deve saperlo.
      const avvisoSeduta = (result as { avvisoSeduta?: string }).avvisoSeduta;
      if (avvisoSeduta) {
        showToast(avvisoSeduta, 'info');
      }

      // Promemoria non salvato (migrazione mancante): va detto, altrimenti l'utente
      // crede di aver impostato un avviso che non arriverà mai.
      const avvisoPromemoria = (result as { avviso?: string | null }).avviso;
      if (avvisoPromemoria) {
        showToast(avvisoPromemoria, 'error');
        setServerError(avvisoPromemoria);
      }

      // Conferma esplicita del promemoria: dice QUANDO arriverà la notifica
      if (!avvisoPromemoria && isImpegno && promemoriaImpegno) {
        try {
          const quando = new Date(`${form.data}T${form.ora || '00:00'}`);
          const avviso = new Date(quando.getTime() - promemoriaImpegno * 60000);
          showToast(
            `Promemoria impostato: notifica e mail il ${format(avviso, "d MMM 'alle' HH:mm", { locale: it })}`,
            'info'
          );
        } catch {
          showToast('Promemoria impostato', 'info');
        }
      }

      // 3. WhatsApp Redirect (Free notification)
      if (sendWhatsApp && selectedCliente?.telefono) {
        const dateStr = format(parseISO(form.data), 'dd/MM/yyyy', { locale: it });
        const timeStr = form.ora;
        const msg = `Ciao ${selectedCliente.nome}, ti confermo la guida per il ${dateStr} alle ore ${timeStr}. Ricordati che le guide vanno disdette almeno 24h prima. A presto!`;
        const waLink = generateWhatsAppLink(selectedCliente.telefono, false, msg);
        
        // Open WhatsApp in a new tab
        setTimeout(() => {
          window.open(waLink, '_blank');
        }, 1000); // Small delay to let the toast be seen
      }
      
      if (!appointmentId) {
        localStorage.setItem('lastApptDate', form.data);
        localStorage.setItem('lastApptTime', form.ora);
      }
      
      setLoading(false);
      onSuccess?.();
    } catch (error: any) {
      console.error("Submission error: ", error);
      setServerError(error.message || "Errore imprevisto durante il salvataggio.");
      setLoading(false);
    }
  };

  if (fetching) return <div className="py-24 flex items-center justify-center"><Loader2 className="animate-spin text-blue-500" size={40} /></div>;

  const isView = mode === 'view';

  const handleNoteBlur = async (e: React.FocusEvent<HTMLTextAreaElement>) => {
    if (!appointmentId) return;
    const newNote = e.target.value;
    if (newNote === form.note) return;
    
    setIsUpdatingNote(true);
    const result = await updateAppointmentNoteAction(appointmentId, newNote || null);
    setIsUpdatingNote(false);
    
    if (result.success) {
      setForm(prev => ({ ...prev, note: newNote }));
      showToast('Nota aggiornata con successo!', 'success');
    } else {
      showToast(result.error || 'Errore salvataggio nota', 'error');
    }
  };

  return (
    <div className="animate-fade-in p-1">
      <form onSubmit={handleSubmit} className="space-y-6">
        
        {/* TIPO APPUNTAMENTO TOGGLE — in visualizzazione è solo indicativo: si apre
            direttamente sulla scheda giusta (guida o altro impegno) e non si cambia */}
        <div className="flex bg-[#F4F4F4] p-1 rounded-2xl h-12 items-center shadow-inner">
          <button 
            type="button" 
            onClick={() => { if (!isView) setIsImpegno(false); }}
            disabled={isView}
            className={cn(
              "flex-1 h-10 rounded-xl text-[10px] font-black transition-all uppercase tracking-widest", 
              !isImpegno ? "bg-white text-blue-600 shadow-sm border border-zinc-100" : "text-zinc-400",
              isView && "cursor-default"
            )}
          >
            Guida Cliente
          </button>
          <button 
            type="button" 
            onClick={() => { if (!isView) setIsImpegno(true); }}
            disabled={isView}
            className={cn(
              "flex-1 h-10 rounded-xl text-[10px] font-black transition-all uppercase tracking-widest", 
              isImpegno ? "bg-white text-blue-600 shadow-sm border border-zinc-100" : "text-zinc-400",
              isView && "cursor-default"
            )}
          >
            Altro Impegno
          </button>
        </div>

        {/* CLIENTE O NOME IMPEGNO */}
        <div className="space-y-2">
          <label className={LABEL_CLS}>
            {isImpegno ? <ShieldCheck size={13} /> : <User size={13} />} 
            {isImpegno ? 'NOME IMPEGNO' : 'CLIENTE'}
          </label>
          
          {isImpegno ? (
            <div className="relative" ref={impegniDropdownRef}>
              <input
                required
                disabled={isView}
                value={nomeImpegno}
                onChange={(e) => { setNomeImpegno(e.target.value); setShowImpegniDropdown(true); }}
                onFocus={() => setShowImpegniDropdown(true)}
                className={isView ? VIEW_BLOCK_CLS : INPUT_CLS}
                placeholder="Es: Teoria B, Riunione, Ferie..."
              />
              {showImpegniDropdown && dropdownItems.length > 0 && !isView && (
                <div className="absolute z-50 w-full mt-2 bg-white dark:bg-zinc-900 border border-zinc-100 dark:border-zinc-800 rounded-[20px] shadow-2xl shadow-black/5 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                  <div className="max-h-[280px] overflow-y-auto p-2">
                    {dropdownItems.map((item, index) => {
                      if (item.type === 'header') {
                        return (
                          <div 
                            key={`header-${item.label}-${index}`}
                            className="px-4 py-2 text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-widest text-center select-none"
                          >
                            {item.label}
                          </div>
                        );
                      }
                      
                      return (
                        <div
                          key={`commitment-${item.name}-${index}`}
                          onClick={() => { setNomeImpegno(item.name); setShowImpegniDropdown(false); }}
                          className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-xl transition-all text-sm font-semibold text-zinc-900 dark:text-zinc-100 cursor-pointer group"
                        >
                          <div className="flex-1 flex items-center justify-between mr-2">
                            <span>{item.name}</span>
                            {item.isMine && (
                              <span className="text-[9px] bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-full font-black uppercase">
                                Tuoi
                              </span>
                            )}
                          </div>
                          
                          <ConfirmBubble
                            title="Elimina definitivamente"
                            message={`Sei sicuro di voler eliminare l'impegno "${item.name}"?`}
                            confirmLabel="Elimina"
                            onConfirm={() => executeDeleteImpegnoName(item.name, item.id)}
                            trigger={
                              <button
                                type="button"
                                className="p-1.5 text-zinc-400 dark:text-zinc-500 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-all active:scale-95 shrink-0 ml-2"
                                title="Elimina impegno"
                              >
                                <Trash2 size={14} />
                              </button>
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            isView ? (
            <div className={VIEW_BLOCK_CLS}>
              <div className="flex-1 min-w-0 pr-4">
                <div className="flex items-baseline gap-2 min-w-0">
                  <p className="truncate font-bold">{selectedCliente ? `${selectedCliente.cognome} ${selectedCliente.nome}` : 'Nessun cliente'}</p>
                </div>
              </div>
              {selectedCliente && (
                <div className="flex gap-2 shrink-0 items-center">
                  {selectedCliente.telefono && (
                    <>
                      <a 
                        href={`tel:${selectedCliente.telefono.replace(/\D/g, '')}`} 
                        className="h-10 px-3 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 transition-colors flex items-center gap-2 group"
                        title="Chiama"
                      >
                        <Phone size={14} className="shrink-0" />
                        <span className="hidden sm:inline text-[10px] font-black uppercase tracking-wider">{selectedCliente.telefono}</span>
                      </a>
                      <WhatsAppButton 
                        phone={selectedCliente.telefono} 
                        appointmentData={{ date: form.data, time: form.ora, duration: form.durata }}
                        showLabel={false}
                        variant="ghost"
                        className="bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 rounded-xl hover:bg-emerald-100 transition-colors h-10 shadow-sm border border-emerald-100/50"
                      />
                    </>
                  )}
                  <Link href={`/clienti/${form.cliente_id}`} className="w-10 h-10 bg-zinc-100 dark:bg-zinc-800 text-zinc-400 rounded-xl hover:bg-zinc-200 transition-colors flex items-center justify-center shadow-sm border border-zinc-100 dark:border-zinc-800/50">
                    <ExternalLink size={14} />
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <ClientAutocomplete 
                key={selectedCliente?.id || 'none'}
                clients={clienti}
                onSelect={handleClienteChange}
                onQueryChange={setSearchQuery}
                defaultValue={selectedCliente}
                className="flex-1"
                placeholder="Cerca per cognome o nome..."
              />
              <button
                type="button"
                onClick={() => setAddingCliente(true)}
                className="shrink-0 w-12 h-12 bg-purple-50 text-purple-600 rounded-[16px] flex items-center justify-center hover:bg-purple-100 transition-all border border-purple-100/50"
                title="Aggiungi nuovo cliente"
              >
                  <Plus size={20} />
                </button>
              </div>
            )
          )}
          {isView && appointmentId && (
            <div className="flex justify-center gap-3 md:gap-4 mb-4 mt-2 animate-in fade-in slide-in-from-top-1 duration-300">
              {/* MODIFICA */}
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMode('edit')}
                  className="w-10 h-10 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl flex items-center justify-center hover:bg-blue-100 transition-all active:scale-95 shadow-sm border border-blue-100/50 dark:border-blue-900/30"
                  title="Modifica"
                >
                  <Pencil size={18} />
                </button>
                <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider">Modifica</span>
              </div>

              {/* PRONTO PER ESAME */}
              {!isImpegno && (
                <div className="flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      if (!form.cliente_id) return;
                      setIsExamModalOpen(true);
                    }}
                    className="w-10 h-10 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 rounded-xl flex items-center justify-center hover:bg-emerald-100 transition-all active:scale-95 shadow-sm border border-emerald-100/50 dark:border-emerald-900/30"
                    title="Pronto per Esame"
                  >
                    <GraduationCap size={18} />
                  </button>
                  <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider">Esame</span>
                </div>
              )}

              {/* ANNULLA */}
              <div className="flex flex-col items-center gap-1.5">
                <ConfirmBubble
                  title="Annulla appuntamento"
                  message="Vuoi annullare questa guida? L'azione è reversibile solo manualmente."
                  confirmLabel="Annulla Guida"
                  onConfirm={async () => {
                    setLoading(true); 
                    if (!navigator.onLine) {
                      await addToOfflineQueue('appuntamento', 'cancel', { id: appointmentId });
                      showToast('Sei offline. Appuntamento annullato in locale.', 'info');
                      onSuccess();
                      return;
                    }
                    const result = await cancelAppointmentAction(appointmentId!); 
                    if (result.success) {
                      showToast('Appuntamento annullato', 'info');
                      onSuccess(); 
                    } else {
                      showToast(result.error || 'Errore durante l\'annullamento', 'error');
                      setLoading(false);
                    }
                  }}
                  trigger={
                    <button 
                      type="button" 
                      disabled={form.stato === 'annullato'}  
                      className="w-10 h-10 bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400 rounded-xl flex items-center justify-center hover:bg-orange-100 transition-all active:scale-95 disabled:opacity-30 shadow-sm border border-orange-100/50 dark:border-orange-900/30"
                      title="Annulla"
                    >
                      <X size={18} />
                    </button>
                  }
                />
                <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider">Annulla</span>
              </div>

              {/* ELIMINA */}
              <div className="flex flex-col items-center gap-1.5">
                <ConfirmBubble
                  title="Elimina definitivamente"
                  message="Sei sicuro di voler eliminare questo record? Non potrai tornare indietro."
                  confirmLabel="Elimina"
                  onConfirm={async () => {
                    setLoading(true); 
                    if (!navigator.onLine) {
                      await addToOfflineQueue('appuntamento', 'delete', { id: appointmentId });
                      showToast('Sei offline. Appuntamento eliminato in locale.', 'info');
                      onSuccess();
                      return;
                    }
                    const result = await deleteAppointmentAction(appointmentId!); 
                    if (result.success) {
                      showToast('Appuntamento eliminato definitivamente', 'info');
                      onSuccess(); 
                    } else {
                      showToast(result.error || 'Errore durante l\'eliminazione', 'error');
                      setLoading(false);
                    }
                  }}
                  trigger={
                    <button
                      type="button"
                      className="w-10 h-10 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-xl flex items-center justify-center hover:bg-red-100 transition-all active:scale-95 shadow-sm border border-red-100/50 dark:border-red-900/30"
                      title="Elimina"
                    >
                      <Trash2 size={18} />
                    </button>
                  }
                />
                <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider">Elimina</span>
              </div>
            </div>
          )}

          {/* NOTE (Auto-resizing) - Moved here if IS Impegno */}
          {isImpegno && (
            <div className="mt-4 space-y-2 animate-in fade-in slide-in-from-top-2 group">
              <div className="flex justify-between items-center">
                <label className={LABEL_CLS}>📝 NOTE</label>
                <div className="flex items-center gap-1">
                  {isUpdatingNote && <Loader2 className="animate-spin text-blue-500 mr-2" size={12} />}
                  
                  {isView && (
                    <div className="flex gap-1 opacity-100 transition-opacity">
                      {!isEditingNote && form.note && (
                         <>
                           <button 
                             type="button" 
                             onClick={() => setIsEditingNote(true)}
                             className="p-1.5 hover:bg-blue-50 text-blue-600 rounded-lg transition-all"
                             title="Modifica nota"
                           >
                             <Pencil size={14} />
                           </button>
                           
                           <ConfirmBubble
                             title="Elimina nota"
                             message="Vuoi cancellare questa nota?"
                             confirmLabel="Elimina"
                             onConfirm={async () => {
                               setIsUpdatingNote(true);
                               const res = await updateAppointmentNoteAction(appointmentId!, null);
                               setIsUpdatingNote(false);
                               if (res.success) {
                                 setForm(prev => ({ ...prev, note: '' }));
                                 showToast('Nota eliminata', 'success');
                                onSuccess();
                               }
                             }}
                             trigger={
                               <button 
                                 type="button" 
                                 className="p-1.5 hover:bg-red-50 text-red-500 rounded-lg transition-all"
                                 title="Elimina nota"
                               >
                                 <Trash2 size={14} />
                               </button>
                             }
                           />
                         </>
                      )}
                      {(isEditingNote || !form.note) && (
                        <button 
                          type="button" 
                          onClick={async () => {
                            if (!noteRef.current) return;
                            setIsUpdatingNote(true);
                            const res = await updateAppointmentNoteAction(appointmentId!, noteRef.current.value);
                            setIsUpdatingNote(false);
                            if (res.success) {
                              setForm(prev => ({ ...prev, note: noteRef.current?.value || '' }));
                              setIsEditingNote(false);
                              showToast('Nota salvata', 'success');
                              onSuccess();
                            }
                          }}
                          className="p-1.5 bg-blue-600 text-white rounded-lg shadow-lg shadow-blue-500/20 hover:scale-105 active:scale-95 transition-all"
                          title="Salva nota"
                        >
                          <Save size={14} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {(isEditingNote || !form.note || !isView) ? (
                <textarea 
                  ref={noteRef}
                  rows={1} 
                  defaultValue={form.note} 
                  onChange={(e) => {
                    if (!isView) setForm(prev => ({ ...prev, note: e.target.value }));
                  }}
                  className={cn(
                    INPUT_CLS,
                    'resize-none py-4 leading-relaxed transition-all rounded-[16px] px-4 text-sm font-semibold outline-none focus:ring-4 focus:ring-blue-500/5 focus:border-blue-400 w-full min-h-[48px]',
                    isView && "bg-white border-blue-100 ring-2 ring-blue-500/5 shadow-inner"
                  )} 
                  placeholder="Note aggiuntive per l'impegno..." 
                />
              ) : (
                <div 
                  onClick={() => setIsEditingNote(true)}
                  className="w-full bg-[#F4F4F4]/50 border border-transparent rounded-[16px] px-4 py-3 text-sm font-semibold text-zinc-600 italic cursor-pointer hover:bg-white hover:border-zinc-200 transition-all min-h-[48px] flex items-center"
                >
                  {form.note}
                </div>
              )}
            </div>
          )}

          {/*
            PROMEMORIA dell'impegno: avvisa il PROPRIETARIO DEL CALENDARIO
            (push + email all'indirizzo dell'istruttore) con il preavviso scelto.
            Es. "R.C. ACI Collesalvetti" di sabato → 1 giorno prima / 2 ore prima.
          */}
          {isImpegno && (
            <div className="mt-4 space-y-2 animate-in fade-in slide-in-from-top-2">
              <label className={LABEL_CLS}>⏰ PROMEMORIA</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { minuti: null, label: 'Mai' },
                  { minuti: 120, label: '2 ore prima' },
                  { minuti: 240, label: '4 ore prima' },
                  { minuti: 720, label: '12 ore prima' },
                  { minuti: 1440, label: '1 giorno prima' },
                ].map(opzione => {
                  const attivo = promemoriaImpegno === opzione.minuti;
                  return (
                    <button
                      key={String(opzione.minuti)}
                      type="button"
                      disabled={isView}
                      onClick={() => setPromemoriaImpegno(opzione.minuti)}
                      className={cn(
                        'h-10 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all active:scale-95 disabled:opacity-60',
                        attivo
                          ? 'bg-amber-500 text-white border-amber-500 shadow-sm shadow-amber-500/20'
                          : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:border-zinc-300'
                      )}
                    >
                      {opzione.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-zinc-400 font-bold ml-1 leading-snug">
                {promemoriaImpegno ? (() => {
                  // "Attivo" + QUANDO arriverà (data e ora esatte), così si capisce subito
                  const etichetta = promemoriaImpegno >= 1440
                    ? '1 giorno prima'
                    : promemoriaImpegno >= 60
                      ? `${promemoriaImpegno / 60} ore prima`
                      : `${promemoriaImpegno} minuti prima`;
                  let quando = '';
                  try {
                    const inizio = new Date(`${form.data}T${form.ora || '00:00'}`);
                    if (!Number.isNaN(inizio.getTime())) {
                      const avviso = new Date(inizio.getTime() - promemoriaImpegno * 60000);
                      quando = ` (${format(avviso, "d MMM 'alle' HH:mm", { locale: it })})`;
                    }
                  } catch {
                    /* data non valida: si mostra solo il preavviso */
                  }
                  return `Promemoria ATTIVO: notifica e mail ${etichetta}${quando}.`;
                })() : 'Nessun promemoria per questo impegno.'}
              </p>

              {/*
                PROVA PUSH (solo amministratori / account di Manuele).
                Programma la mail fra 3 minuti: quando Resend la spedisce, il webhook
                manda la push. Serve a verificare la catena senza aspettare il preavviso.
              */}
              {mayTestPush && appointmentId && mode !== 'view' && (
                <button
                  type="button"
                  disabled={provaPushInCorso}
                  onClick={async () => {
                    setProvaPushInCorso(true);
                    try {
                      const { provaPushImpegnoAction } = await import('@/actions/appointment_actions');
                      const esito = await provaPushImpegnoAction(appointmentId);
                      if (esito.success && 'quando' in esito && esito.quando) {
                        showToast(
                          `Push di prova programmata per le ${format(new Date(esito.quando), 'HH:mm')} (fra 3 min). Nessuna mail di prova al cliente.`,
                          'success'
                        );
                      } else {
                        showToast(('error' in esito && esito.error) || 'Prova non programmata', 'error');
                      }
                    } catch {
                      showToast('Errore durante la prova push', 'error');
                    } finally {
                      setProvaPushInCorso(false);
                    }
                  }}
                  className="mt-2 w-full h-9 rounded-xl border border-dashed border-amber-400 text-amber-600 dark:text-amber-400 text-[10px] font-black uppercase tracking-wider active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {provaPushInCorso ? <Loader2 size={12} className="animate-spin" /> : <BellRing size={12} />}
                  Prova push fra 3 minuti
                </button>
              )}
            </div>
          )}
        </div>



        {/* DATA E ORARI */}
        <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 items-end">
          <div className="space-y-2 w-full sm:w-[170px] shrink-0">
            <label className={LABEL_CLS}>📅 DATA</label>
            {isView ? (
              <div className={VIEW_BLOCK_CLS}>{format(parseISO(form.data), 'dd MMM yyyy', { locale: it })}</div>
            ) : (
              <DatePicker selected={form.data ? new Date(form.data) : new Date()} onChange={(date) => date && setForm(prev => ({ ...prev, data: date.toISOString().split('T')[0] }))} required />
            )}
          </div>
          <div className="space-y-2 flex-1 w-full min-w-[80px]">
            <label className={LABEL_CLS}>🕒 INIZIO</label>
            {isView ? (
              <div className={VIEW_BLOCK_CLS}>{form.ora}</div>
            ) : (
              <Select
                options={TIME_OPTIONS.map(t => ({ id: t, label: t }))}
                value={form.ora}
                onChange={(val: string) => setForm(prev => ({ ...prev, ora: val }))}
                className="w-full"
              />
            )}
          </div>
          <div className="space-y-2 flex-1 w-full min-w-[100px]">
            <label className={LABEL_CLS}><Clock size={13} /> DURATA</label>
            {isView ? (
              <div className={VIEW_BLOCK_CLS}>{form.durata} min</div>
            ) : durationMode !== 'custom' ? (
              <Select
                options={[
                  { id: '30', label: '30 min' },
                  { id: '60', label: '60 min' },
                  { id: 'custom', label: 'Personalizzato' }
                ]}
                value={durationMode}
                onChange={(val) => {
                  if (val === 'custom') {
                    setDurationMode('custom');
                  } else {
                    const numVal = Number(val);
                    setDurationMode(val as '30' | '60');
                    setForm(prev => ({ ...prev, durata: numVal }));
                  }
                }}
              />
            ) : (
              <div className="flex gap-1">
                <input 
                  type="number" 
                  title="Minuti" 
                  autoFocus 
                  value={form.durata} 
                  onChange={(e) => setForm(prev => ({ ...prev, durata: Number(e.target.value) }))} 
                  className={cn(INPUT_CLS, "px-2 text-center")} 
                />
                <button 
                  type="button" 
                  onClick={() => { setDurationMode('60'); setForm(prev => ({ ...prev, durata: 60 })); }} 
                  className="w-8 h-12 rounded-[16px] bg-zinc-100 text-zinc-500 hover:bg-zinc-200 transition-all flex items-center justify-center shrink-0"
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
          <div className="space-y-2 flex-1 w-full min-w-[80px]">
            <label className={LABEL_CLS}>🏁 FINE</label>
            {isView ? (
              <div className={cn(VIEW_BLOCK_CLS, 'text-blue-600 font-bold border-blue-50 bg-blue-50/20 justify-center')}>
                {oraFine}
              </div>
            ) : (
              <Select
                options={TIME_OPTIONS.map(t => ({ id: t, label: t }))}
                value={oraFine}
                onChange={handleHoraFineChange}
                className="w-full text-blue-600 font-bold"
              />
            )}
          </div>
        </div>

        {/* NOTE (Auto-resizing) - Moved here if NOT Impegno, or moved up if IS Impegno */}
        {!isImpegno && (
          <div className="space-y-2 animate-in fade-in slide-in-from-top-2 group">
            <div className="flex justify-between items-center">
              <label className={LABEL_CLS}>📝 NOTE</label>
              <div className="flex items-center gap-1">
                {isUpdatingNote && <Loader2 className="animate-spin text-blue-500 mr-2" size={12} />}
                
                {isView && (
                  <div className="flex gap-1 opacity-100 transition-opacity">
                    {!isEditingNote && form.note && (
                       <>
                         <button 
                           type="button" 
                           onClick={() => setIsEditingNote(true)}
                           className="p-1.5 hover:bg-blue-50 text-blue-600 rounded-lg transition-all"
                           title="Modifica nota"
                         >
                           <Pencil size={14} />
                         </button>
                         
                         <ConfirmBubble
                           title="Elimina nota"
                           message="Vuoi cancellare questa nota?"
                           confirmLabel="Elimina"
                           onConfirm={async () => {
                             setIsUpdatingNote(true);
                             const res = await updateAppointmentNoteAction(appointmentId!, null);
                             setIsUpdatingNote(false);
                             if (res.success) {
                               setForm(prev => ({ ...prev, note: '' }));
                               showToast('Nota eliminata', 'success');
                             }
                           }}
                           trigger={
                             <button 
                               type="button" 
                               className="p-1.5 hover:bg-red-50 text-red-500 rounded-lg transition-all"
                               title="Elimina nota"
                             >
                               <Trash2 size={14} />
                             </button>
                           }
                         />
                       </>
                    )}
                    {(isEditingNote || !form.note) && (
                      <button 
                        type="button" 
                        onClick={async () => {
                          if (!noteRef.current) return;
                          setIsUpdatingNote(true);
                          const res = await updateAppointmentNoteAction(appointmentId!, noteRef.current.value);
                          setIsUpdatingNote(false);
                          if (res.success) {
                            setForm(prev => ({ ...prev, note: noteRef.current?.value || '' }));
                            setIsEditingNote(false);
                            showToast('Nota salvata', 'success');
                            onSuccess();
                          }
                        }}
                        className="p-1.5 bg-blue-600 text-white rounded-lg shadow-lg shadow-blue-500/20 hover:scale-105 active:scale-95 transition-all"
                        title="Salva nota"
                      >
                        <Save size={14} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {(isEditingNote || !form.note || !isView) ? (
              <textarea 
                ref={noteRef}
                rows={1} 
                defaultValue={form.note} 
                onChange={(e) => {
                  if (!isView) setForm(prev => ({ ...prev, note: e.target.value }));
                }}
                className={cn(
                  INPUT_CLS,
                  'resize-none py-4 leading-relaxed transition-all rounded-[16px] px-4 text-sm font-semibold outline-none focus:ring-4 focus:ring-blue-500/5 focus:border-blue-400 w-full min-h-[48px]',
                  isView && "bg-white border-blue-100 ring-2 ring-blue-500/5 shadow-inner"
                )} 
                placeholder="Note aggiuntive..." 
              />
            ) : (
              <div 
                onClick={() => setIsEditingNote(true)}
                className="w-full bg-[#F4F4F4]/50 border border-transparent rounded-[16px] px-4 py-3 text-sm font-semibold text-zinc-600 italic cursor-pointer hover:bg-white hover:border-zinc-200 transition-all min-h-[48px] flex items-center"
              >
                {form.note}
              </div>
            )}
          </div>
        )}

        {/* PATENTE (Solo per Guida Cliente) */}
        {!isImpegno && (
          <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
            <label className={LABEL_CLS}><ShieldCheck size={13} /> PATENTE</label>
            {isView ? (
              <div className={VIEW_BLOCK_CLS}>{patenti.find(p => p.id === form.patente_id)?.tipo || 'B'}</div>
            ) : (
              <PatentePicker
                options={patenti.map(p => ({ id: p.id, label: p.tipo }))}
                value={form.patente_id}
                onChange={handlePatenteChange}
                placeholder="Seleziona Patente"
              />
            )}
          </div>
        )}

        {/* ISTRUTTORE */}
        <div className="space-y-2">
          <label className={LABEL_CLS}>👤 ISTRUTTORE</label>
          {isView ? (
              <div className={VIEW_BLOCK_CLS}>
              <div className="w-2.5 h-2.5 rounded-full mr-3 shrink-0" style={{ backgroundColor: selectedIstruttore?.colore || '#3b82f6' }} />
              <span className="truncate">{selectedIstruttore ? `${selectedIstruttore.cognome} ${selectedIstruttore.nome}` : 'Non assegnato'}</span>
            </div>
          ) : (
            <IstruttorePicker
              options={[...istruttori]
                .sort((a, b) => `${a.cognome} ${a.nome}`.localeCompare(`${b.cognome} ${b.nome}`, 'it'))
                .map(i => {
                  const isBusy = !availableSlots.instructor_ids.includes(i.id);
                  return {
                    id: i.id,
                    label: `${i.cognome} ${i.nome}`.trim(),
                    color: i.colore,
                    info: isBusy ? 'Occupato' : undefined,
                    disabled: isBusy,
                  };
                })}
              value={form.istruttore_id}
              onChange={handleIstruttoreChange}
              placeholder="Seleziona istruttore..."
            />
          )}
        </div>

        {/* VEICOLO E CAMBIO (Solo per Guida Cliente) */}
        {!isImpegno && (
          <div className={cn("grid gap-4 items-end", isMoto ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1")}>
            <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
              <label className={LABEL_CLS}><Car size={13} /> VEICOLO</label>
              {isView ? (
                <div className={VIEW_BLOCK_CLS}>
                  {selectedVeicolo ? veicoloLabel(selectedVeicolo) : 'Nessun veicolo'}
                </div>
              ) : (
                <VehiclePicker
                  options={availableVeicoli.map(v => ({
                    id: v.id,
                    label: veicoloLabel(v),
                    color: v.colore,
                  }))}
                  value={form.veicolo_id}
                  onChange={(val: string) => {
                    const veh = veicoli.find((v: Veicolo) => v.id === val) || null;
                    setSelectedVeicolo(veh);
                    setForm(prev => ({
                      ...prev,
                      veicolo_id: val,
                      // Il TIPO CAMBIO segue sempre il mezzo reale: mai "Manuale" con una moto
                      // automatica (o viceversa). Evita accoppiate impossibili da guidare.
                      ...(veh ? { cambio: (veh.cambio_manuale ? 'manuale' : 'automatico') as 'manuale' | 'automatico' } : {}),
                    }));
                  }}
                  placeholder="Seleziona veicolo..."
                />
              )}
            </div>

            {isMoto && (
              <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
                <label className={LABEL_CLS}>⚙️ TIPO CAMBIO</label>
                <div className="flex bg-zinc-100 border border-zinc-100 p-1 rounded-2xl h-12 items-center shadow-sm">
                  {(['manuale', 'automatico'] as const).map(opt => (
                    <button key={opt} disabled={isView} type="button" onClick={() => handleCambioChange(opt)} className={cn("flex-1 h-10 rounded-xl text-[10px] font-black transition-all", form.cambio === opt ? "bg-white text-blue-600 shadow-sm border border-zinc-100" : "text-zinc-400 uppercase")}>
                      {opt.charAt(0).toUpperCase() + opt.slice(1)}
                    </button>
                  ))}
                </div>
                {/* Il cambio scelto filtra davvero le moto: se non ce ne sono, va detto */}
                {!isView && availableVeicoli.length === 0 && (
                  <p className="text-[10px] font-bold text-amber-600 dark:text-amber-500 px-1">
                    {form.cambio === 'automatico'
                      ? 'Nessuna moto automatica libera in questo orario'
                      : 'Nessuna moto manuale libera in questo orario'}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {serverError && <p className="p-4 bg-red-50 text-red-600 text-[11px] font-black rounded-2xl border border-red-100 text-center uppercase tracking-wide">{serverError}</p>}

        {/* NOTIFICATION TOGGLE */}
        {!isImpegno && !isView && (
          <div className="pt-2 animate-in fade-in slide-in-from-top-2">
            {/*
              Colori FISSI (nessuna variante dark): il riquadro resta blu identico alla vista
              chiara anche in tema scuro. Con `bg-blue-50/50` il 50% di trasparenza lasciava
              trasparire lo sfondo scuro e il box risultava slavato/illeggibile.
            */}
            <button
              type="button"
              onClick={() => setSendEmail(!sendEmail)}
              className={cn(
                "w-full flex items-center justify-between p-4 rounded-2xl border transition-all",
                sendEmail 
                  ? "bg-blue-50 border-blue-200 text-blue-700" 
                  : "bg-zinc-100 border-zinc-200 text-zinc-500"
              )}
            >
              <div className="flex items-center gap-3">
                <div className={cn(
                  "w-10 h-10 rounded-xl flex items-center justify-center transition-all",
                  sendEmail ? "bg-blue-600 text-white shadow-lg shadow-blue-500/20" : "bg-zinc-200 text-zinc-500"
                )}>
                  <MessageCircle size={18} />
                </div>
                <div className="text-left">
                  <p className="text-xs font-black uppercase tracking-widest">Notifica Email</p>
                  <p className="text-[10px] font-medium opacity-70">Invia conferma all'allievo</p>
                </div>
              </div>
              <div className={cn(
                "w-12 h-6 rounded-full relative transition-all duration-300",
                sendEmail ? "bg-blue-600" : "bg-zinc-300"
              )}>
                <div className={cn(
                  "absolute top-1 w-4 h-4 rounded-full bg-white transition-all duration-300",
                  sendEmail ? "left-7" : "left-1"
                )} />
              </div>
            </button>

            {sendEmail && selectedCliente && !selectedCliente.email && (
              <div className="mt-3 p-4 bg-amber-50 border border-amber-200 rounded-2xl">
                <p className="text-[11px] font-bold text-amber-700 uppercase tracking-wide mb-2">
                  ⚠️ Il cliente non ha un'email. Inseriscila per inviare:
                </p>
                <input
                  type="email"
                  required
                  placeholder="Inserisci email cliente..."
                  className="w-full bg-white text-black caret-black placeholder:text-zinc-500 border border-amber-200 rounded-xl px-4 h-11 text-sm font-medium outline-none focus:ring-2 focus:ring-amber-500 [color-scheme:light]"
                  value={emailFallback}
                  onChange={(e) => setEmailFallback(e.target.value)}
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => setSendWhatsApp(!sendWhatsApp)}
              className={cn(
                "hidden w-full items-center justify-between p-4 rounded-2xl border transition-all mt-3",
                sendWhatsApp 
                  ? "bg-emerald-50/50 border-emerald-100 text-emerald-700" 
                  : "bg-zinc-50 border-zinc-100 text-zinc-400"
              )}
            >
              <div className="flex items-center gap-3">
                <div className={cn(
                  "w-10 h-10 rounded-xl flex items-center justify-center transition-all",
                  sendWhatsApp ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/20" : "bg-zinc-200 text-zinc-400"
                )}>
                  <MessageCircle size={18} />
                </div>
                <div className="text-left">
                  <p className="text-xs font-black uppercase tracking-widest">Notifica WhatsApp</p>
                  <p className="text-[10px] font-medium opacity-70">Apri invio rapido conferma</p>
                </div>
              </div>
              <div className={cn(
                "w-12 h-6 rounded-full relative transition-all duration-300",
                sendWhatsApp ? "bg-emerald-600" : "bg-zinc-300"
              )}>
                <div className={cn(
                  "absolute top-1 w-4 h-4 rounded-full bg-white transition-all duration-300",
                  sendWhatsApp ? "left-7" : "left-1"
                )} />
              </div>
            </button>
          </div>
        )}

        {/* BOTTOM ACTIONS */}
        <div className="pt-6">
          {isView ? (
            <div className="flex flex-col gap-3">

              
              {isCompleted && (
                <div className="text-center pt-2">
                  <span className="inline-flex items-center gap-2 text-[10px] font-black text-emerald-600 bg-emerald-50 px-10 py-3 rounded-full uppercase tracking-[0.2em] border border-emerald-100 shadow-sm animate-pulse-subtle">
                    ✓ GUIDA SVOLTA
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <button disabled={loading} type="submit" className="w-full h-14 rounded-2xl font-black text-white bg-blue-600 hover:bg-blue-700 shadow-xl shadow-blue-500/30 transition-all uppercase text-[11px] tracking-widest flex items-center justify-center gap-3 active:scale-95">
                {loading ? <Loader2 className="animate-spin" size={22} /> : (appointmentId ? 'SALVA MODIFICHE' : 'CONFERMA')}
              </button>
              <button 
                type="button" 
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onCancel();
                }} 
                className="w-full h-14 rounded-2xl font-bold text-zinc-400 hover:bg-zinc-100 transition-all uppercase text-[11px] tracking-widest"
              >
                Indietro
              </button>
            </div>
          )}
        </div>
      </form>

      {/* Modal Quick-Add Cliente */}
      <Modal 
        isOpen={addingCliente} 
        onClose={() => setAddingCliente(false)} 
        title="Veloce: Nuovo Cliente"
      >
        {addingCliente && (
          <SchedaClienteForm
            patenti={patenti}
          defaultValues={searchQuery ? {
            cognome: searchQuery.split(' ')[0] || '',
            nome: searchQuery.split(' ').slice(1).join(' ') || '',
            telefono: '',
            email: '',
            patente_richiesta_id: null,
            preferenza_cambio: null
          } : undefined}
          onCancel={() => setAddingCliente(false)}
          onSuccess={async (newId) => {
            // Refresh client list
            const { data } = await supabase.from('clienti').select('*').order('cognome');
            const sorted = data ?? [];
            setClienti(sorted);
            
            const newClient = (sorted as Cliente[]).find((c: Cliente) => c.id === newId);
            if (newClient) {
              handleClienteChange(newClient);
            }
            setAddingCliente(false);
            showToast('Cliente aggiunto e selezionato', 'success');
          }}
        />
        )}
      </Modal>

      {/* Pronto per Esame Modal */}
      {!isImpegno && (
        <AssignExamSessionModal 
          isOpen={isExamModalOpen}
          onClose={() => setIsExamModalOpen(false)}
          clienteId={form.cliente_id}
          onSuccess={() => {
            showToast('Allievo pronto per esame!', 'success');
            onSuccess();
          }}
        />
      )}
    </div>
  );
};
