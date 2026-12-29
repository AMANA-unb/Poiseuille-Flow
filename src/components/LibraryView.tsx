import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  FolderOpen,
  GitCompare,
  LogIn,
  LogOut,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { SavedStudy } from '../types/duct';
import { formatNumber, formatSmart, getShapeLabel } from '../utils/formatters';
import { MiniCrossSectionSvg } from './ComparatorView';

interface LibraryViewProps {
  user: User | null;
  authReady: boolean;
  studies: SavedStudy[];
  loading: boolean;
  errorMsg: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onLoadStudy: (study: SavedStudy) => void;
  onCompareStudy: (study: SavedStudy) => void;
  onRenameStudy: (studyId: string, title: string, notes: string) => Promise<void>;
  onDeleteStudy: (studyId: string) => Promise<void>;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  user,
  authReady,
  studies,
  loading,
  errorMsg,
  onSignIn,
  onSignOut,
  onLoadStudy,
  onCompareStudy,
  onRenameStudy,
  onDeleteStudy,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const startEdit = (study: SavedStudy) => {
    setEditingId(study.id);
    setEditTitle(study.title);
    setEditNotes(study.notes);
  };

  const commitEdit = async (studyId: string) => {
    setBusyId(studyId);
    try {
      await onRenameStudy(studyId, editTitle, editNotes);
      setEditingId(null);
    } finally {
      setBusyId(null);
    }
  };

  const commitDelete = async (studyId: string) => {
    setBusyId(studyId);
    try {
      await onDeleteStudy(studyId);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Biblioteca de Estudos na Nuvem
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Armazene geometrias, parâmetros hidráulicos e resultados de Poiseuille vinculados à sua conta Google.
          </p>
        </div>

        {authReady && user && (
          <div className="flex items-center gap-3 text-xs">
            <span className="text-slate-600 dark:text-slate-300">
              {user.displayName || user.email}
            </span>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {!authReady ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-12 text-center text-sm text-slate-500">
          Verificando sessão na nuvem...
        </div>
      ) : !user ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-10 text-center space-y-4">
          <div className="mx-auto w-11 h-11 rounded-xl bg-blue-50 dark:bg-cyan-500/10 flex items-center justify-center text-blue-700 dark:text-cyan-400">
            <Cloud className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Entre para acessar seus estudos salvos
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              Seus projetos de seção transversal ficam isolados e protegidos na nuvem para consulta, comparação e emissão de relatórios técnicos de qualquer dispositivo.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-blue-700 dark:bg-cyan-600 text-white hover:bg-blue-800 dark:hover:bg-cyan-500 transition-colors"
          >
            <LogIn className="w-4 h-4" />
            Entrar com Google
          </button>
        </div>
      ) : loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-12 text-center text-sm text-slate-500">
          Carregando estudos salvos...
        </div>
      ) : studies.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D111A] p-12 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Sua biblioteca na nuvem ainda está vazia.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Volte ao Simulador, configure uma seção transversal e clique em "Salvar Estudo" no topo da tela.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {studies.map((study) => {
            const isEditing = editingId === study.id;
            const isConfirmingDel = confirmDeleteId === study.id;
            const dateStr = new Date(study.updatedAtMs).toLocaleString('pt-BR', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={study.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-4 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start gap-3.5">
                  <MiniCrossSectionSvg outerLoop={study.outerLoop} holes={study.holes} size={48} />
                  <div className="flex-1 min-w-0">
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editTitle}
                          maxLength={120}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        />
                        <textarea
                          rows={2}
                          value={editNotes}
                          maxLength={1000}
                          onChange={(e) => setEditNotes(e.target.value)}
                          placeholder="Observações técnicas..."
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === study.id}
                            onClick={() => void commitEdit(study.id)}
                            className="px-3 py-1 text-xs font-medium rounded bg-blue-700 dark:bg-cyan-600 text-white"
                          >
                            Salvar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {study.title}
                        </h3>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
                          <span>{getShapeLabel(study.shapeType)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{study.fluid.name}</span>
                          <span aria-hidden="true">·</span>
                          <span>{dateStr}</span>
                        </div>
                        {study.notes && (
                          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                            {study.notes}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Tabular Key Metrics */}
                <div className="grid grid-cols-4 gap-2 pt-3 border-t border-slate-200/70 dark:border-slate-800 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">Po (f·Re)</div>
                    <div className="font-semibold text-blue-700 dark:text-cyan-400">
                      {formatNumber(study.results.poDarcy, 4)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">Dh (mm)</div>
                    <div className="text-slate-800 dark:text-slate-200">
                      {formatNumber(study.results.dhMm, 2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">ΔP/L (Pa/m)</div>
                    <div className="text-slate-800 dark:text-slate-200">
                      {formatSmart(study.results.dpPerMeterPa)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">η_SV</div>
                    <div className="text-slate-800 dark:text-slate-200">
                      {formatNumber(study.results.saintVenantEff, 1)}%
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onLoadStudy(study)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Abrir
                    </button>
                    <button
                      type="button"
                      onClick={() => onCompareStudy(study)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <GitCompare className="w-3.5 h-3.5" />
                      Comparar
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEdit(study)}
                      className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                      aria-label="Editar título e observações"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {isConfirmingDel ? (
                      <div className="flex items-center gap-1 text-xs">
                        <button
                          type="button"
                          disabled={busyId === study.id}
                          onClick={() => void commitDelete(study.id)}
                          className="px-2 py-1 rounded bg-rose-600 text-white font-medium"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-1 text-slate-500"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(study.id)}
                        className="p-1.5 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                        aria-label="Excluir estudo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
