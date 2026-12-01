'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Edit3,
  Search,
  CheckSquare,
  Square,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  Save,
  RefreshCw,
  Users
} from 'lucide-react';
import api from '@/lib/axios';

interface BulkEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  volunteers: any[];
  availableBatches?: string[];
  title?: string;
}

interface EditableVolunteer {
  _id: string;
  name: string;
  registrationNumber: string;
  email: string;
  phoneNumber: string;
  batch: string;
  gender: string;
  residenceType: string;
}

type QuickFilter = 'all' | 'missing_gender' | 'missing_residence' | 'missing_contact' | 'modified';

const toEditable = (v: any): EditableVolunteer => ({
  _id: String(v._id),
  name: v.name || '',
  registrationNumber: (v.registrationNumber || '').toUpperCase(),
  email: v.email || '',
  phoneNumber: v.phoneNumber || '',
  batch: v.batch ? String(v.batch) : '',
  gender: v.gender || '',
  residenceType: v.residenceType || '',
});

const isRowModified = (curr: EditableVolunteer, orig?: EditableVolunteer): boolean => {
  if (!orig) return false;
  return (
    curr.name.trim() !== orig.name.trim() ||
    curr.registrationNumber.trim().toUpperCase() !== orig.registrationNumber.trim().toUpperCase() ||
    curr.email.trim().toLowerCase() !== orig.email.trim().toLowerCase() ||
    curr.phoneNumber.trim() !== orig.phoneNumber.trim() ||
    curr.batch.trim() !== orig.batch.trim() ||
    curr.gender !== orig.gender ||
    curr.residenceType !== orig.residenceType
  );
};

export default function BulkEditModal({
  isOpen,
  onClose,
  onSuccess,
  volunteers,
  availableBatches = ['2026', '2025', '2024'],
  title = 'Edit All Volunteers',
}: BulkEditModalProps) {
  const [rows, setRows] = useState<EditableVolunteer[]>([]);
  const [originalMap, setOriginalMap] = useState<Map<string, EditableVolunteer>>(new Map());
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [bulkBatchValue, setBulkBatchValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const batches = useMemo(() => {
    const set = new Set<string>([
      ...availableBatches,
      ...volunteers.map(v => (v.batch ? String(v.batch).trim() : '')).filter(Boolean),
      '2026',
      '2025',
      '2024',
    ]);
    return Array.from(set).sort((a, b) => (parseInt(b) || 0) - (parseInt(a) || 0));
  }, [availableBatches, volunteers]);

  useEffect(() => {
    if (isOpen) {
      const initialRows = volunteers.map(toEditable);
      const map = new Map<string, EditableVolunteer>();
      initialRows.forEach(r => map.set(r._id, { ...r }));
      setRows(initialRows);
      setOriginalMap(map);
      setSearchQuery('');
      setQuickFilter('all');
      setCheckedIds([]);
      setBulkBatchValue('');
      setError('');
      setSuccessMsg('');
    }
  }, [isOpen, volunteers]);

  const modifiedRows = useMemo(
    () => rows.filter(r => isRowModified(r, originalMap.get(r._id))),
    [rows, originalMap]
  );

  const modifiedIdSet = useMemo(
    () => new Set(modifiedRows.map(r => r._id)),
    [modifiedRows]
  );

  const counts = useMemo(() => {
    let missingGender = 0;
    let missingResidence = 0;
    let missingContact = 0;
    rows.forEach(r => {
      const orig = originalMap.get(r._id);
      if (!orig?.gender) missingGender += 1;
      if (!orig?.residenceType) missingResidence += 1;
      if (!orig?.phoneNumber) missingContact += 1;
    });
    return {
      all: rows.length,
      missingGender,
      missingResidence,
      missingContact,
      modified: modifiedRows.length,
    };
  }, [rows, originalMap, modifiedRows.length]);

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter(r => {
      const orig = originalMap.get(r._id);
      if (quickFilter === 'missing_gender' && orig?.gender) return false;
      if (quickFilter === 'missing_residence' && orig?.residenceType) return false;
      if (quickFilter === 'missing_contact' && orig?.phoneNumber) return false;
      if (quickFilter === 'modified' && !modifiedIdSet.has(r._id)) return false;

      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.registrationNumber.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.phoneNumber.toLowerCase().includes(q)
      );
    });
  }, [rows, originalMap, quickFilter, searchQuery, modifiedIdSet]);

  if (!isOpen) return null;

  const updateRowField = (id: string, field: keyof EditableVolunteer, value: string) => {
    setRows(prev =>
      prev.map(r => (r._id === id ? { ...r, [field]: value } : r))
    );
  };

  const toggleCheckOne = (id: string) => {
    setCheckedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const visibleIds = visibleRows.map(r => r._id);
  const allVisibleChecked = visibleIds.length > 0 && visibleIds.every(id => checkedIds.includes(id));

  const toggleCheckAllVisible = () => {
    if (allVisibleChecked) {
      setCheckedIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setCheckedIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const applyToChecked = (field: 'gender' | 'residenceType' | 'batch', value: string) => {
    if (checkedIds.length === 0) return;
    const checkedSet = new Set(checkedIds);
    setRows(prev =>
      prev.map(r => (checkedSet.has(r._id) ? { ...r, [field]: value } : r))
    );
  };

  const handleResetAll = () => {
    const resetRows = volunteers.map(toEditable);
    setRows(resetRows);
    setError('');
    setSuccessMsg('');
  };

  const handleSaveAll = async () => {
    setError('');
    setSuccessMsg('');

    if (modifiedRows.length === 0) {
      onClose();
      return;
    }

    const invalidRow = modifiedRows.find(r => !r.name.trim() || !r.registrationNumber.trim());
    if (invalidRow) {
      setError('Full Name and Registration Number cannot be empty for any modified volunteer.');
      return;
    }

    setSaving(true);
    try {
      const payloadUpdates = modifiedRows.map(r => ({
        _id: r._id,
        name: r.name.trim(),
        registrationNumber: r.registrationNumber.trim().toUpperCase(),
        email: r.email.trim(),
        phoneNumber: r.phoneNumber.trim(),
        batch: r.batch.trim(),
        gender: r.gender,
        residenceType: r.residenceType,
      }));

      let updatedCount = 0;
      let rowErrors: string[] = [];

      try {
        const { data } = await api.put('/users/bulk-update', { updates: payloadUpdates });
        updatedCount = data.updatedCount ?? payloadUpdates.length;
        if (Array.isArray(data.errors) && data.errors.length > 0) {
          rowErrors = data.errors.map((e: any) => `${e.name || e.id}: ${e.message}`);
        }
      } catch (bulkErr: any) {
        // Fallback to individual PUT /users/:id if /bulk-update route is unavailable
        if (bulkErr?.response?.status === 404) {
          const chunkSize = 8;
          for (let i = 0; i < payloadUpdates.length; i += chunkSize) {
            const chunk = payloadUpdates.slice(i, i + chunkSize);
            const results = await Promise.allSettled(
              chunk.map(item =>
                api.put(`/users/${item._id}`, {
                  name: item.name,
                  registrationNumber: item.registrationNumber,
                  email: item.email || undefined,
                  phoneNumber: item.phoneNumber || undefined,
                  batch: item.batch || undefined,
                  gender: item.gender || undefined,
                  residenceType: item.residenceType || undefined,
                })
              )
            );
            results.forEach((res, idx) => {
              if (res.status === 'fulfilled') {
                updatedCount += 1;
              } else {
                const failedItem = chunk[idx];
                rowErrors.push(
                  `${failedItem.name}: ${res.reason?.response?.data?.message || 'Update failed'}`
                );
              }
            });
          }
        } else {
          throw bulkErr;
        }
      }

      if (rowErrors.length > 0 && updatedCount === 0) {
        setError(rowErrors[0]);
        return;
      }

      if (rowErrors.length > 0) {
        setSuccessMsg(`Updated ${updatedCount} volunteer(s). ${rowErrors.length} failed: ${rowErrors[0]}`);
        onSuccess();
      } else {
        setSuccessMsg(`Successfully updated ${updatedCount} volunteer(s)!`);
        onSuccess();
        setTimeout(() => {
          onClose();
        }, 700);
      }
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Failed to save bulk updates.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          className="bg-white rounded-2xl shadow-2xl w-full max-w-7xl h-[92vh] flex flex-col overflow-hidden border border-gray-200"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-gradient-to-r from-slate-50 to-blue-50/40 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-nss-blue text-white flex items-center justify-center shadow-sm">
                <Edit3 size={20} />
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-black text-gray-900 flex items-center gap-2">
                  <span>{title}</span>
                  <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-blue-100 text-nss-blue">
                    {rows.length} loaded
                  </span>
                </h2>
                <p className="text-xs text-gray-500">
                  Update Male/Female, Hosteller/Day Scholar, Batch, Contact, or Name directly in one place, then click Save All.
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition-colors cursor-pointer"
              title="Close"
            >
              <X size={22} />
            </button>
          </div>

          {/* Filter & Search Toolbar */}
          <div className="px-5 py-3 border-b border-gray-100 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
            <div className="relative w-full lg:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
              <input
                type="text"
                placeholder="Search by name, reg no, email, contact..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 outline-none focus:border-nss-blue text-xs sm:text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${counts.all})` },
                  { id: 'missing_gender', label: `Missing Gender (${counts.missingGender})` },
                  { id: 'missing_residence', label: `Missing Residence (${counts.missingResidence})` },
                  { id: 'missing_contact', label: `Missing Contact (${counts.missingContact})` },
                  { id: 'modified', label: `Modified (${counts.modified})` },
                ] as { id: QuickFilter; label: string }[]
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQuickFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    quickFilter === tab.id
                      ? 'bg-nss-blue text-white shadow-sm'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Bulk Apply Bar (appears when rows are checked inside editor) */}
          {checkedIds.length > 0 && (
            <div className="px-5 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 text-xs font-bold">
                <Users size={15} className="text-emerald-400" />
                <span>{checkedIds.length} row{checkedIds.length > 1 ? 's' : ''} checked - Quick Apply:</span>
                <button
                  type="button"
                  onClick={() => setCheckedIds([])}
                  className="text-[11px] text-slate-300 hover:text-white underline ml-1 cursor-pointer"
                >
                  Clear
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-xl">
                  <span className="text-[10px] font-bold text-slate-400 px-1.5 uppercase">Gender:</span>
                  {(['Male', 'Female', 'Other'] as const).map(g => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => applyToChecked('gender', g)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-700 hover:bg-blue-600 transition-colors cursor-pointer"
                    >
                      {g}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-xl">
                  <span className="text-[10px] font-bold text-slate-400 px-1.5 uppercase">Res:</span>
                  {(['Hosteller', 'Day Scholar'] as const).map(res => (
                    <button
                      key={res}
                      type="button"
                      onClick={() => applyToChecked('residenceType', res)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-700 hover:bg-purple-600 transition-colors cursor-pointer"
                    >
                      {res}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-xl">
                  <select
                    value={bulkBatchValue}
                    onChange={e => setBulkBatchValue(e.target.value)}
                    className="bg-slate-700 text-white text-[11px] font-bold rounded-lg px-2 py-1 outline-none cursor-pointer"
                  >
                    <option value="">Set Batch...</option>
                    {batches.map(b => (
                      <option key={b} value={b}>Batch {b}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!bulkBatchValue}
                    onClick={() => bulkBatchValue && applyToChecked('batch', bulkBatchValue)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Alerts */}
          {(error || successMsg) && (
            <div className="px-5 pt-3 shrink-0">
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              {successMsg && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2">
                  <CheckCircle2 size={16} className="shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}
            </div>
          )}

          {/* Editable Table */}
          <div className="flex-1 overflow-auto px-5 py-3">
            {visibleRows.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-gray-400 py-16">
                <Users size={40} className="mb-2 opacity-50" />
                <p className="text-sm font-bold text-gray-600">No volunteers match this filter</p>
                <p className="text-xs text-gray-400 mt-1">Try switching back to All or clearing your search query.</p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[1020px]">
                <thead className="sticky top-0 z-10 bg-gray-50 border-y border-gray-200 text-[11px] font-black text-gray-500 uppercase tracking-wider">
                  <tr>
                    <th className="p-2.5 w-10 text-center">
                      <button
                        type="button"
                        onClick={toggleCheckAllVisible}
                        className="text-gray-500 hover:text-nss-blue cursor-pointer inline-flex items-center"
                        title={allVisibleChecked ? 'Deselect visible rows' : 'Select all visible rows for quick apply'}
                      >
                        {allVisibleChecked ? <CheckSquare size={16} className="text-nss-blue" /> : <Square size={16} />}
                      </button>
                    </th>
                    <th className="p-2.5 w-10 text-center">#</th>
                    <th className="p-2.5 min-w-[180px]">Full Name</th>
                    <th className="p-2.5 w-32">Reg. No.</th>
                    <th className="p-2.5 min-w-[190px]">Email</th>
                    <th className="p-2.5 w-32">Contact No.</th>
                    <th className="p-2.5 w-28">Batch</th>
                    <th className="p-2.5 w-48">Gender (1-Click)</th>
                    <th className="p-2.5 w-44">Residence (1-Click)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {visibleRows.map((row, idx) => {
                    const isMod = modifiedIdSet.has(row._id);
                    const isChecked = checkedIds.includes(row._id);
                    return (
                      <tr
                        key={row._id}
                        className={`transition-colors ${
                          isMod
                            ? 'bg-emerald-50/50 hover:bg-emerald-50/80'
                            : isChecked
                            ? 'bg-blue-50/40 hover:bg-blue-50/60'
                            : 'hover:bg-gray-50/70'
                        }`}
                      >
                        <td className="p-2 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleCheckOne(row._id)}
                            className="w-4 h-4 rounded text-nss-blue focus:ring-nss-blue cursor-pointer border-gray-300"
                          />
                        </td>
                        <td className="p-2 text-center font-mono text-gray-400 font-bold">
                          <div className="flex items-center justify-center gap-1">
                            {isMod && <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Modified" />}
                            <span>{idx + 1}</span>
                          </div>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={row.name}
                            onChange={e => updateRowField(row._id, 'name', e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 focus:border-nss-blue outline-none font-semibold text-gray-900 bg-white"
                            placeholder="Full Name"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={row.registrationNumber}
                            onChange={e => updateRowField(row._id, 'registrationNumber', e.target.value.toUpperCase())}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 focus:border-nss-blue outline-none font-mono font-bold uppercase text-gray-800 bg-white"
                            placeholder="Reg No"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="email"
                            value={row.email}
                            onChange={e => updateRowField(row._id, 'email', e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 focus:border-nss-blue outline-none font-mono text-gray-700 bg-white"
                            placeholder="Email address"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={row.phoneNumber}
                            onChange={e => updateRowField(row._id, 'phoneNumber', e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 focus:border-nss-blue outline-none font-mono text-gray-700 bg-white"
                            placeholder="Phone no."
                          />
                        </td>
                        <td className="p-2">
                          <select
                            value={row.batch}
                            onChange={e => updateRowField(row._id, 'batch', e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-gray-200 focus:border-nss-blue outline-none font-bold text-gray-700 bg-white cursor-pointer"
                          >
                            <option value="">-</option>
                            {batches.map(b => (
                              <option key={b} value={b}>{b}</option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 gap-0.5">
                            {(['Male', 'Female', 'Other'] as const).map(g => {
                              const active = row.gender === g;
                              const activeClass =
                                g === 'Male'
                                  ? 'bg-blue-600 text-white shadow-xs'
                                  : g === 'Female'
                                  ? 'bg-pink-600 text-white shadow-xs'
                                  : 'bg-purple-600 text-white shadow-xs';
                              return (
                                <button
                                  key={g}
                                  type="button"
                                  onClick={() => updateRowField(row._id, 'gender', active ? '' : g)}
                                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                                    active ? activeClass : 'text-gray-600 hover:bg-white'
                                  }`}
                                >
                                  {g}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="p-2">
                          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 gap-0.5">
                            {(['Hosteller', 'Day Scholar'] as const).map(res => {
                              const active = row.residenceType === res;
                              const activeClass =
                                res === 'Hosteller'
                                  ? 'bg-purple-600 text-white shadow-xs'
                                  : 'bg-amber-600 text-white shadow-xs';
                              return (
                                <button
                                  key={res}
                                  type="button"
                                  onClick={() => updateRowField(row._id, 'residenceType', active ? '' : res)}
                                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                                    active ? activeClass : 'text-gray-600 hover:bg-white'
                                  }`}
                                >
                                  {res}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-gray-100 bg-gray-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 text-xs">
              <span className={`font-extrabold px-3 py-1 rounded-full ${
                modifiedRows.length > 0
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-gray-200 text-gray-600'
              }`}>
                {modifiedRows.length} volunteer{modifiedRows.length === 1 ? '' : 's'} modified
              </span>
              {modifiedRows.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  disabled={saving}
                  className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900 font-bold cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw size={13} /> Reset All
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 font-bold text-xs sm:text-sm hover:bg-gray-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveAll}
                disabled={saving || modifiedRows.length === 0}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-nss-blue hover:bg-blue-800 text-white font-bold text-xs sm:text-sm shadow-md shadow-blue-500/20 transition-all cursor-pointer disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" /> Saving {modifiedRows.length}...
                  </>
                ) : (
                  <>
                    <Save size={16} /> Save All Changes ({modifiedRows.length})
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
