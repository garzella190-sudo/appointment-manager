'use client';

import React from 'react';
import { GraduationCap, UserCircle, Clock, Users, Lock, Unlock } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Dati minimi di una seduta per l'anteprima rapida. */
export type SedutaAnteprima = {
  nome: string | null;
  data: string;
  ora_inizio: string | null;
  esaminatore: string | null;
  n_candidati: number | null;
  istruttori_ids: string[] | null;
  /** Nomi degli allievi già inseriti nella seduta */
  candidati: string[];
};

const LARGHEZZA = 300;
const MARGINE = 12;
/** Altezza stimata: serve a non far uscire il pannello dallo schermo */
const ALTO_STIMATO = 320;

/**
 * ANTEPRIMA DELLA SEDUTA D'ESAME (mouseover su PC, pressione prolungata su mobile).
 *
 * Mostra a prima vista quello che serve: nome della seduta, esaminatore, orario,
 * quanti allievi sono inseriti e i loro nomi. Si chiude da sola quando il mouse si
 * muove o, su mobile, poco dopo aver sollevato il dito.
 */
export function AnteprimaEsame({
  seduta,
  rect,
  onClose
}: {
  seduta: SedutaAnteprima;
  rect: DOMRect;
  onClose?: () => void;
}) {
  const posizione = (() => {
    if (typeof window === 'undefined') return { left: rect.left, top: rect.top };
    let left = rect.right + MARGINE;
    if (left + LARGHEZZA > window.innerWidth - MARGINE) {
      left = Math.max(MARGINE, rect.left - LARGHEZZA - MARGINE);
    }
    // su schermi stretti (mobile) si apre sotto la bolla
    if (window.innerWidth < 640) {
      left = Math.max(MARGINE, Math.min(rect.left, window.innerWidth - LARGHEZZA - MARGINE));
    }
    let top = rect.top;
    if (top + ALTO_STIMATO > window.innerHeight - MARGINE) {
      top = Math.max(MARGINE, window.innerHeight - ALTO_STIMATO - MARGINE);
    }
    return { left, top };
  })();

  const occupaSpazio = (seduta.istruttori_ids || []).length > 0;
  const ora = String(seduta.ora_inizio || '08:30').slice(0, 5);

  return (
    <div
      role="tooltip"
      onClick={onClose}
      className="fixed z-[9999] pointer-events-none animate-in fade-in zoom-in-95 duration-150"
      style={{ left: posizione.left, top: posizione.top, width: LARGHEZZA }}
    >
      <div className="rounded-2xl border border-violet-200 dark:border-violet-800 bg-white dark:bg-zinc-900 shadow-2xl shadow-violet-900/20 overflow-hidden">
        {/* Intestazione */}
        <div
          className={cn(
            'px-3 py-2 flex items-start gap-2',
            occupaSpazio
              ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white'
              : 'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-200'
          )}
        >
          <GraduationCap size={16} strokeWidth={3} className="mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-[12px] font-black uppercase tracking-tight truncate">
              {seduta.nome || 'Seduta d\'esame'}
            </p>
            <p className={cn('text-[10px] font-bold flex items-center gap-1', occupaSpazio ? 'text-white/80' : 'text-violet-500')}>
              {occupaSpazio ? <Lock size={9} /> : <Unlock size={9} />}
              {occupaSpazio ? 'Istruttore impegnato' : 'Virtuale · spazio libero'}
            </p>
          </div>
        </div>

        {/* Dati principali */}
        <div className="px-3 py-2 space-y-1.5 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-[11px]">
            <UserCircle size={12} className="text-violet-500 shrink-0" />
            <span className="font-bold text-zinc-500 dark:text-zinc-400">Esaminatore:</span>
            <span className="font-black text-zinc-900 dark:text-white truncate">
              {seduta.esaminatore || 'da assegnare'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px]">
            <Clock size={12} className="text-violet-500 shrink-0" />
            <span className="font-bold text-zinc-500 dark:text-zinc-400">Orario:</span>
            <span className="font-black text-zinc-900 dark:text-white">{ora}</span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px]">
            <Users size={12} className="text-violet-500 shrink-0" />
            <span className="font-bold text-zinc-500 dark:text-zinc-400">Allievi:</span>
            <span className="font-black text-zinc-900 dark:text-white">
              {seduta.candidati.length}
              {seduta.n_candidati ? ` / ${seduta.n_candidati}` : ''}
            </span>
          </div>
        </div>

        {/* Candidati inseriti */}
        <div className="px-3 py-2">
          <p className="text-[9px] font-black uppercase tracking-widest text-zinc-400 mb-1">
            Candidati in seduta
          </p>
          {seduta.candidati.length === 0 ? (
            <p className="text-[11px] font-bold text-zinc-400 italic">Nessun allievo inserito</p>
          ) : (
            <ul className="max-h-36 overflow-hidden space-y-0.5">
              {seduta.candidati.slice(0, 8).map((nome, indice) => (
                <li
                  key={`${nome}-${indice}`}
                  className="text-[11px] font-bold text-zinc-700 dark:text-zinc-300 truncate flex items-center gap-1"
                >
                  <span className="w-1 h-1 rounded-full bg-violet-400 shrink-0" />
                  {nome}
                </li>
              ))}
              {seduta.candidati.length > 8 && (
                <li className="text-[10px] font-black text-violet-600 dark:text-violet-400">
                  +{seduta.candidati.length - 8} altri
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="px-3 py-1.5 bg-zinc-50 dark:bg-zinc-800/50">
          <p className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider">
            Clicca la bolla per la scheda completa
          </p>
        </div>
      </div>
    </div>
  );
}
