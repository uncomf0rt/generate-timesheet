import {
  AlertTriangle,
  Calendar,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Pen,
  Settings2,
  Sparkle,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as api from '@/lib/api';
import { ADOProject, Config, EmployeeInfo, OAuthToken, SignatureData } from '../lib/types';

interface Props {
  config: Config;
  onChange: (key: keyof Config, value: any) => void;
  onGenerate: () => void;
  onClearData: () => void;
  loading: boolean;
  jiraToken?: OAuthToken;
  onJiraLogin: () => void;
  onJiraLogout: () => void;
  onCheckJiraHandoff?: () => void;
  /** Refresh the stored token. Resolves false when it could not be refreshed. */
  onRefreshJiraToken?: () => Promise<boolean>;
  jiraLoginLoading?: boolean;
  employeeInfo: EmployeeInfo;
  onEmployeeInfoChange: (field: keyof EmployeeInfo, value: string) => void;
  signatureData?: SignatureData;
  onOpenSignatureModal: () => void;
  forceEmployeeFormOpen?: number;
  onChangePassphrase?: () => void;
}

type JiraStatus = 'checking' | 'valid' | 'invalid' | 'offline' | 'disconnected';

const EMPLOYEE_FORM_VISIBLE_KEY = 'timesheet_employee_form_visible';
const AZURE_JIRA_VISIBLE_KEY = 'timesheet_azure_jira_visible';

const ConfigurationPanel: React.FC<Props> = ({
  config,
  onChange,
  onGenerate,
  onClearData,
  loading,
  jiraToken,
  onJiraLogin,
  onJiraLogout,
  onCheckJiraHandoff,
  onRefreshJiraToken,
  jiraLoginLoading = false,
  employeeInfo,
  onEmployeeInfoChange,
  signatureData,
  onOpenSignatureModal,
  forceEmployeeFormOpen,
  onChangePassphrase,
}) => {
  // ============================================================================
  // STATE HOOKS - Local UI state with localStorage persistence
  // ============================================================================
  const [employeeFormVisible, setEmployeeFormVisible] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem(EMPLOYEE_FORM_VISIBLE_KEY);
      if (stored !== null) {
        return stored === 'true';
      }
    }
    return true;
  });

  const [azureJiraVisible, setAzureJiraVisible] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem(AZURE_JIRA_VISIBLE_KEY);
      if (stored !== null) {
        return stored === 'true';
      }
    }
    return true;
  });

  // Sync employeeFormVisible to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem(EMPLOYEE_FORM_VISIBLE_KEY, String(employeeFormVisible));
  }, [employeeFormVisible]);

  // Sync azureJiraVisible to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem(AZURE_JIRA_VISIBLE_KEY, String(azureJiraVisible));
  }, [azureJiraVisible]);

  // Effect: Force open employee form when triggered from parent
  useEffect(() => {
    if (forceEmployeeFormOpen && forceEmployeeFormOpen > 0) {
      setEmployeeFormVisible(true);
    }
  }, [forceEmployeeFormOpen]);

  // ============================================================================
  // STATE HOOKS - ADO
  // ============================================================================
  const [projects, setProjects] = useState<ADOProject[]>([]);
  const [selectedProjects, setSelectedProjects] = useState<string[]>(
    config.adoProject
      ? config.adoProject
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean)
      : []
  );
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [projectDropdownOpen, setProjectDropdownOpen] = useState(false);

  // ============================================================================
  // STATE HOOKS - Jira
  // ============================================================================
  const [jiraStatus, setJiraStatus] = useState<JiraStatus>('disconnected');
  // How many times we tried to auto-refresh the token — keeps a rejected
  // token from looping between refresh and health check.
  const autoRefreshCountRef = useRef(0);
  // The refresh callback is recreated on every render of the parent, so it is
  // kept in a ref instead of being an effect dependency.
  const refreshHandlerRef = useRef(onRefreshJiraToken);
  refreshHandlerRef.current = onRefreshJiraToken;

  // ============================================================================
  // REF HOOKS
  // ============================================================================
  const projectDropdownRef = useRef<HTMLDivElement>(null);

  // ============================================================================
  // CALLBACK HOOKS - Defined BEFORE effects that use them
  // ============================================================================

  const fetchProjects = useCallback(async (org: string, pat: string) => {
    if (!org || !pat) {
      setProjects([]);
      return;
    }
    setLoadingProjects(true);
    setProjectsError(null);
    try {
      const projList = await api.getAdoProjects(pat, org);
      setProjects(projList);
    } catch (err: any) {
      const errorMsg = err.response?.data?.error || err.message || 'Failed to fetch projects';
      setProjectsError(errorMsg);
      setProjects([]);
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  // ============================================================================
  // EFFECT HOOKS - Grouped by purpose
  // ============================================================================

  // Check the Jira token health. Re-runs whenever the token changes, and can
  // be triggered by hand from the "Cek Lagi" button.
  const runHealthCheck = useCallback(async () => {
    if (!jiraToken?.access_token) {
      setJiraStatus('disconnected');
      return;
    }

    setJiraStatus('checking');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      const res = await fetch('/api/jira/health', {
        headers: {
          Authorization: `Bearer ${jiraToken.access_token}`,
        },
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);

      if (res.ok && data?.valid) {
        autoRefreshCountRef.current = 0;
        setJiraStatus('valid');
        return;
      }

      if (res.status === 401) {
        // The token was rejected — it may have expired or been revoked. Try a
        // refresh before asking the user to reconnect: Atlassian rotates
        // refresh tokens, so the new one has to be persisted by the caller.
        if (
          jiraToken.refresh_token &&
          refreshHandlerRef.current &&
          autoRefreshCountRef.current < 2
        ) {
          autoRefreshCountRef.current += 1;
          const refreshed = await refreshHandlerRef.current();
          // A new token means another run with the refreshed credentials.
          if (refreshed) return;
        }
        setJiraStatus('invalid');
        return;
      }

      // Network trouble or an upstream failure — not the same as an
      // expired token, so it gets its own message.
      setJiraStatus('offline');
    } catch {
      setJiraStatus('offline');
    } finally {
      clearTimeout(timeout);
    }
  }, [jiraToken]);

  // Effect: Check Jira token health on mount and when token changes
  useEffect(() => {
    void runHealthCheck();
  }, [runHealthCheck]);

  // Effect: Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        projectDropdownRef.current &&
        !projectDropdownRef.current.contains(event.target as Node)
      ) {
        setProjectDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Effect: Auto-fetch projects when org or PAT changes (including on mount)
  useEffect(() => {
    if (config.adoOrg && config.azurePat) {
      fetchProjects(config.adoOrg, config.azurePat);
    } else {
      setProjects([]);
      setSelectedProjects([]);
    }
  }, [config.adoOrg, config.azurePat, fetchProjects]);

  // ============================================================================
  // HANDLERS - Event handlers defined after hooks
  // ============================================================================

  const handlePatChange = (value: string) => {
    onChange('azurePat', value);
    if (!value) {
      setProjects([]);
      setSelectedProjects([]);
      onChange('adoProject', '');
    }
  };

  const handleOrgChange = (value: string) => {
    onChange('adoOrg', value);
    onChange('adoProject', '');
    setSelectedProjects([]);
  };

  const handleProjectToggle = (projectName: string) => {
    const newSelected = selectedProjects.includes(projectName)
      ? selectedProjects.filter((p) => p !== projectName)
      : [...selectedProjects, projectName];
    setSelectedProjects(newSelected);
    onChange('adoProject', newSelected.join(','));
  };

  return (
    <div className="bg-white rounded-[40px] border border-[#E5E2D9] shadow-sm p-8 md:p-10 space-y-10">
      {/* Section 1: Periode Timesheet */}
      <div className="pb-6 border-b border-[#E5E2D9]">
        <h3 className="flex items-center text-sm uppercase tracking-widest font-bold text-[#8E897E] mb-6 pb-4 border-b border-[#E5E2D9]">
          <Calendar className="w-5 h-5 mr-3 text-[#A4B494]" />
          Periode Timesheet
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label
              htmlFor="startDate"
              className="block text-[10px] uppercase font-bold text-[#9A958A] mb-2 tracking-wider"
            >
              Tanggal Mulai
            </label>
            <input
              id="startDate"
              type="date"
              title="Pilih Tanggal Mulai"
              value={config.startDate}
              onChange={(e) => onChange('startDate', e.target.value)}
              className="w-full rounded-2xl border-[#E5E2D9] bg-[#F8F7F3] focus:border-[#A4B494] focus:ring-[#A4B494] sm:text-sm p-3.5 border outline-none text-[#3E3D39]"
            />
          </div>
          <div>
            <label
              htmlFor="endDate"
              className="block text-[10px] uppercase font-bold text-[#9A958A] mb-2 tracking-wider"
            >
              Tanggal Selesai
            </label>
            <input
              id="endDate"
              type="date"
              title="Pilih Tanggal Selesai"
              value={config.endDate}
              onChange={(e) => onChange('endDate', e.target.value)}
              className="w-full rounded-2xl border-[#E5E2D9] bg-[#F8F7F3] focus:border-[#A4B494] focus:ring-[#A4B494] sm:text-sm p-3.5 border outline-none text-[#3E3D39]"
            />
          </div>
        </div>

        {/* Autofill Toggle */}
        <div className="mt-6 pt-6 border-t border-[#E5E2D9]">
          <label className="flex items-center gap-3 cursor-pointer group">
            <div className="relative">
              <input
                type="checkbox"
                checked={config.autoFillFromExternal}
                onChange={(e) => onChange('autoFillFromExternal', e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-10 h-6 bg-[#E5E2D9] rounded-full peer-checked:bg-[#A4B494] transition-colors" />
              <div className="absolute left-0.5 top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform peer-checked:translate-x-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-[#5A6355] block">Auto-fill Aktivitas</span>
              <span className="text-[10px] text-[#9A958A]">
                Isi otomatis aktivitas dari Azure DevOps & Jira (opsional)
              </span>
            </div>
          </label>
        </div>
      </div>

      {/* Section 2: Informasi Karyawan & Tanda Tangan */}
      <div className="border border-[#E5E2D9] rounded-2xl">
        <button
          onClick={() => setEmployeeFormVisible(!employeeFormVisible)}
          className="w-full flex items-center justify-between px-6 py-4 bg-[#EAE7DF] hover:bg-[#E0DDD5] transition-colors rounded-2xl"
        >
          <span className="text-xs font-bold uppercase tracking-widest text-[#5A6355]">
            Informasi Karyawan & Tanda Tangan
          </span>
          {employeeFormVisible ? (
            <ChevronUp className="w-4 h-4 text-[#5A6355]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#5A6355]" />
          )}
        </button>
        {employeeFormVisible && (
          <div className="p-6 bg-white space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label
                  htmlFor="company-input"
                  className="block text-xs font-bold uppercase tracking-wider text-[#8E897E] mb-2"
                >
                  Perusahaan
                </label>
                <select
                  id="company-input"
                  value={employeeInfo.company}
                  onChange={(e) => onEmployeeInfoChange('company', e.target.value)}
                  className="w-full rounded-xl border border-[#E5E2D9] px-4 py-2.5 text-sm focus:border-[#A4B494] focus:ring focus:ring-[#A4B494]/20 outline-none transition-shadow bg-white"
                >
                  <option value="ENIGMA">ENIGMA</option>
                  <option value="KOBUS">KOBUS</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="nik-input"
                  className="block text-xs font-bold uppercase tracking-wider text-[#8E897E] mb-2"
                >
                  NIK
                </label>
                <input
                  id="nik-input"
                  type="text"
                  value={employeeInfo.nik}
                  onChange={(e) => onEmployeeInfoChange('nik', e.target.value)}
                  placeholder="Masukkan NIK"
                  className="w-full rounded-xl border border-[#E5E2D9] px-4 py-2.5 text-sm focus:border-[#A4B494] focus:ring focus:ring-[#A4B494]/20 outline-none transition-shadow"
                />
              </div>
              <div>
                <label
                  htmlFor="nama-input"
                  className="block text-xs font-bold uppercase tracking-wider text-[#8E897E] mb-2"
                >
                  Nama Lengkap
                </label>
                <input
                  id="nama-input"
                  type="text"
                  value={employeeInfo.nama}
                  onChange={(e) => onEmployeeInfoChange('nama', e.target.value)}
                  placeholder="Masukkan nama lengkap"
                  className="w-full rounded-xl border border-[#E5E2D9] px-4 py-2.5 text-sm focus:border-[#A4B494] focus:ring focus:ring-[#A4B494]/20 outline-none transition-shadow"
                />
              </div>
              {employeeInfo.company === 'KOBUS' && (
                <div>
                  <label
                    htmlFor="role-input"
                    className="block text-xs font-bold uppercase tracking-wider text-[#8E897E] mb-2"
                  >
                    Consultant Role
                  </label>
                  <input
                    id="role-input"
                    type="text"
                    value={employeeInfo.consultantRole}
                    onChange={(e) => onEmployeeInfoChange('consultantRole', e.target.value)}
                    placeholder="Contoh: Mobile Front End Developer"
                    className="w-full rounded-xl border border-[#E5E2D9] px-4 py-2.5 text-sm focus:border-[#A4B494] focus:ring focus:ring-[#A4B494]/20 outline-none transition-shadow"
                  />
                </div>
              )}
              <div>
                <label
                  htmlFor="diketahui-input"
                  className="block text-xs font-bold uppercase tracking-wider text-[#8E897E] mb-2"
                >
                  Diketahui Oleh (Atasan 1)
                </label>
                <input
                  id="diketahui-input"
                  type="text"
                  value={employeeInfo.diketahuiOleh}
                  onChange={(e) => onEmployeeInfoChange('diketahuiOleh', e.target.value)}
                  placeholder="Nama atasan pertama"
                  className="w-full rounded-xl border border-[#E5E2D9] px-4 py-2.5 text-sm focus:border-[#A4B494] focus:ring focus:ring-[#A4B494]/20 outline-none transition-shadow"
                />
              </div>
              <div>
                <label
                  htmlFor="disetujui-input"
                  className="block text-xs font-bold uppercase tracking-wider text-[#8E897E] mb-2"
                >
                  Disetujui Oleh (Atasan 2)
                </label>
                <input
                  id="disetujui-input"
                  type="text"
                  value={employeeInfo.disetujuiOleh}
                  onChange={(e) => onEmployeeInfoChange('disetujuiOleh', e.target.value)}
                  placeholder="Nama atasan kedua"
                  className="w-full rounded-xl border border-[#E5E2D9] px-4 py-2.5 text-sm focus:border-[#A4B494] focus:ring focus:ring-[#A4B494]/20 outline-none transition-shadow"
                />
              </div>
            </div>

            {/* Signature Section */}
            <div className="pt-4 border-t border-[#E5E2D9]">
              <span className="block text-xs font-bold uppercase tracking-wider text-[#8E897E] mb-3">
                Signature (Dibuat Oleh)
              </span>
              <div className="flex items-center gap-4">
                {signatureData ? (
                  <div className="flex items-center gap-4 p-3 border border-[#E5E2D9] rounded-xl">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={signatureData.imageData}
                      alt="Signature"
                      className="h-12 max-w-32 object-contain"
                    />
                    <button
                      onClick={onOpenSignatureModal}
                      className="text-xs text-[#5A6355] hover:text-[#4A5246] underline"
                    >
                      Ubah
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={onOpenSignatureModal}
                    className="flex items-center gap-2 px-4 py-2.5 border border-dashed border-[#A4B494] rounded-xl text-[#5A6355] hover:bg-[#F8F7F3] transition-colors"
                  >
                    <Pen className="w-4 h-4" />
                    <span className="text-sm">Tambah Tanda Tangan</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Section 3: Azure DevOps & Jira (Collapsible) */}
      <div className="border border-[#E5E2D9] rounded-2xl">
        <button
          onClick={() => setAzureJiraVisible(!azureJiraVisible)}
          aria-expanded={azureJiraVisible}
          aria-controls="azure-jira-panel"
          className="w-full flex items-center justify-between px-6 py-4 bg-[#EAE7DF] hover:bg-[#E0DDD5] transition-colors rounded-2xl"
        >
          <span className="text-xs font-bold uppercase tracking-widest text-[#5A6355]">
            Azure DevOps & Jira
          </span>
          {azureJiraVisible ? (
            <ChevronUp className="w-4 h-4 text-[#5A6355]" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#5A6355]" aria-hidden="true" />
          )}
        </button>
        {azureJiraVisible && (
          <div id="azure-jira-panel" className="p-6 bg-white">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
              {/* Azure DevOps Section */}
              <div>
                <h3 className="flex items-center text-sm uppercase tracking-widest font-bold text-[#8E897E] mb-6 pb-4 border-b border-[#E5E2D9]">
                  <Link2 className="w-5 h-5 mr-3 text-[#5A6355]" />
                  Azure DevOps (Opsional)
                </h3>
                <div className="space-y-5">
                  {/* PAT Field */}
                  <div>
                    <label
                      htmlFor="azurePat"
                      className="block text-[10px] uppercase font-bold text-[#9A958A] mb-2 tracking-wider"
                    >
                      Personal Access Token (PAT)
                    </label>
                    <input
                      id="azurePat"
                      type="password"
                      value={config.azurePat}
                      onChange={(e) => handlePatChange(e.target.value)}
                      placeholder="Paste your Azure DevOps PAT"
                      className="w-full rounded-2xl border-[#E5E2D9] bg-[#F8F7F3] placeholder-[#D4CFC4] focus:border-[#A4B494] focus:ring-[#A4B494] sm:text-sm p-3.5 border outline-none text-[#3E3D39]"
                    />
                  </div>

                  {/* Committer Field */}
                  <div>
                    <label
                      htmlFor="adoEmail"
                      className="block text-[10px] uppercase font-bold text-[#9A958A] mb-2 tracking-wider"
                    >
                      Email Committer
                    </label>
                    <input
                      id="adoEmail"
                      type="text"
                      value={config.adoEmail}
                      onChange={(e) => onChange('adoEmail', e.target.value)}
                      placeholder="email1@company.com, email2@company.com"
                      className="w-full rounded-2xl border-[#E5E2D9] bg-[#F8F7F3] placeholder-[#D4CFC4] focus:border-[#A4B494] focus:ring-[#A4B494] sm:text-sm p-3.5 border outline-none text-[#3E3D39]"
                    />
                    <p className="mt-1.5 text-[10px] text-[#9A958A]">
                      Pisahkan dengan koma (,) untuk menggabungkan commit dari beberapa author (mis.
                      laptop kerja &amp; laptop pribadi).
                    </p>
                  </div>

                  {/* Organization - Text Input */}
                  <div>
                    <label
                      htmlFor="adoOrg"
                      className="block text-[10px] uppercase font-bold text-[#9A958A] mb-2 tracking-wider"
                    >
                      Organization
                    </label>
                    <input
                      id="adoOrg"
                      type="text"
                      value={config.adoOrg}
                      onChange={(e) => handleOrgChange(e.target.value)}
                      placeholder="mycompany"
                      className="w-full rounded-2xl border-[#E5E2D9] bg-[#F8F7F3] placeholder-[#D4CFC4] focus:border-[#A4B494] focus:ring-[#A4B494] sm:text-sm p-3.5 border outline-none text-[#3E3D39]"
                    />
                  </div>

                  {/* Project Dropdown (Multiselect) */}
                  <div ref={projectDropdownRef} className="relative z-[100]">
                    <label
                      htmlFor="projectsDropdown"
                      className="block text-[10px] uppercase font-bold text-[#9A958A] mb-2 tracking-wider"
                    >
                      Projects
                    </label>
                    <div className="relative">
                      <button
                        id="projectsDropdown"
                        type="button"
                        onClick={() => setProjectDropdownOpen(!projectDropdownOpen)}
                        disabled={!config.adoOrg || !config.azurePat || loadingProjects}
                        className="w-full rounded-2xl border-[#E5E2D9] bg-[#F8F7F3] focus:border-[#A4B494] focus:ring-[#A4B494] sm:text-sm p-3.5 border outline-none text-left text-[#3E3D39] flex items-center justify-between disabled:bg-[#EAE7DF] disabled:cursor-not-allowed disabled:text-[#9A958A]"
                      >
                        <span className={selectedProjects.length ? '' : 'text-[#D4CFC4]'}>
                          {loadingProjects ? (
                            <span className="flex items-center gap-2">
                              <Loader2 className="w-4 h-4 animate-spin" />
                              Loading projects...
                            </span>
                          ) : selectedProjects.length > 0 ? (
                            `${selectedProjects.length} project(s) selected`
                          ) : (
                            'Select projects'
                          )}
                        </span>
                        {config.adoOrg && config.azurePat && (
                          <ChevronDown
                            className={`w-4 h-4 text-[#9A958A] transition-transform ${projectDropdownOpen ? 'rotate-180' : ''}`}
                          />
                        )}
                      </button>

                      {projectDropdownOpen && (
                        <div className="absolute z-50 w-full mt-1 bg-white rounded-2xl border border-[#E5E2D9] shadow-lg max-h-60 overflow-auto">
                          {projects.length === 0 && !loadingProjects && (
                            <div className="p-3 text-sm text-[#9A958A]">
                              {projectsError || 'No projects found'}
                            </div>
                          )}
                          {projects.map((project) => (
                            <label
                              key={project.id}
                              className={`flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-[#F8F7F3] ${selectedProjects.includes(project.name) ? 'bg-[#F8F7F3]' : ''}`}
                            >
                              <input
                                type="checkbox"
                                checked={selectedProjects.includes(project.name)}
                                onChange={() => handleProjectToggle(project.name)}
                                className="w-4 h-4 rounded border-[#E5E2D9] text-[#A4B494] focus:ring-[#A4B494]"
                              />
                              <span className="text-sm text-[#3E3D39]">{project.name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Jira Section */}
              <div>
                <h3 className="flex items-center text-sm uppercase tracking-widest font-bold text-[#8E897E] mb-6 pb-4 border-b border-[#E5E2D9]">
                  <Settings2 className="w-5 h-5 mr-3 text-[#A4B494]" />
                  Jira (Opsional)
                </h3>
                <div className="space-y-5">
                  {/* Jira OAuth Status */}
                  <div
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    tabIndex={-1}
                    className="outline-none"
                  >
                    {jiraStatus === 'checking' && (
                      <div className="bg-[#F8F7F3] border border-[#E5E2D9] rounded-2xl p-4 flex items-center gap-2">
                        <Loader2
                          className="w-4 h-4 animate-spin text-[#9A958A]"
                          aria-hidden="true"
                        />
                        <span className="text-sm text-[#9A958A]">Memeriksa koneksi Jira...</span>
                      </div>
                    )}
                    {jiraStatus === 'valid' && (
                      <div className="bg-[#E7F5E4] border border-[#5A6355]/20 rounded-2xl p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <CheckCircle className="w-5 h-5 text-[#5A6355]" aria-hidden="true" />
                          <span className="text-sm font-semibold text-[#5A6355]">
                            Terhubung ke Jira
                          </span>
                        </div>
                        <button
                          onClick={onJiraLogout}
                          className="text-xs font-bold text-[#5A6355] hover:underline flex items-center gap-1"
                        >
                          <LogOut className="w-3 h-3" aria-hidden="true" />
                          Putuskan
                        </button>
                      </div>
                    )}
                    {jiraStatus === 'invalid' && (
                      <div className="bg-[#FAF1E0] border border-[#D4B987] rounded-2xl p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-5 h-5 text-[#7C5F2E]" aria-hidden="true" />
                          <span className="text-sm font-semibold text-[#5C4A2A]">
                            Jira perlu dihubungkan kembali
                          </span>
                        </div>
                        <button
                          onClick={onJiraLogin}
                          disabled={jiraLoginLoading}
                          className="text-xs font-bold text-[#7C5F2E] hover:underline flex items-center gap-1 disabled:opacity-50"
                        >
                          <LogIn className="w-3 h-3" aria-hidden="true" />
                          Hubungkan Lagi
                        </button>
                      </div>
                    )}
                    {jiraStatus === 'offline' && (
                      <div className="bg-[#F8F7F3] border border-[#E5E2D9] rounded-2xl p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-5 h-5 text-[#9A958A]" aria-hidden="true" />
                          <span className="text-sm text-[#5C4A2A]">
                            Tidak dapat menghubungi server Jira
                          </span>
                        </div>
                        <button
                          onClick={() => void runHealthCheck()}
                          className="text-xs font-bold text-[#7C5F2E] hover:underline"
                        >
                          Cek Lagi
                        </button>
                      </div>
                    )}
                    {jiraStatus === 'disconnected' && (
                      <div className="space-y-3">
                        <button
                          onClick={onJiraLogin}
                          disabled={jiraLoginLoading}
                          aria-busy={jiraLoginLoading}
                          className="w-full px-4 py-3 rounded-2xl bg-[#A4B494] text-white text-sm font-bold uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-[#94A484] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          {jiraLoginLoading ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                              Menghubungkan...
                            </>
                          ) : (
                            <>
                              <LogIn className="w-4 h-4" aria-hidden="true" />
                              Hubungkan dengan Jira
                            </>
                          )}
                        </button>
                        {onCheckJiraHandoff && (
                          <button
                            onClick={onCheckJiraHandoff}
                            className="w-full text-xs font-bold text-[#7C5F2E] hover:underline"
                          >
                            Sudah menyetujui di tab lain? Cek lagi
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className="pt-6 h-16 border-t border-[#E5E2D9] flex justify-end gap-4 items-center">
        {onChangePassphrase && (
          <button
            onClick={onChangePassphrase}
            className="h-full flex items-center gap-2 px-5 rounded-full text-xs font-bold uppercase tracking-wider transition-all shadow-sm border bg-white text-[#5A6355] border-[#E5E2D9] hover:bg-[#F8F7F3]"
            title="Ganti passphrase enkripsi"
          >
            <KeyRound className="w-4 h-4" />
            Change Passphrase
          </button>
        )}
        {config.adoOrg ||
        config.adoEmail ||
        config.azurePat ||
        jiraStatus === 'valid' ||
        employeeInfo.nik ||
        employeeInfo.nama ? (
          <button
            onClick={onClearData}
            className="h-full flex items-center gap-2 px-6 rounded-full text-xs font-bold uppercase tracking-wider transition-all shadow-sm border bg-white text-[#9C5C4F] border-[#E5E2D9] hover:bg-[#FBF5F2]"
            title="Hapus data kredensial yang tersimpan di browser"
          >
            <Trash2 className="w-4 h-4" />
            Hapus Data
          </button>
        ) : null}
        <button
          onClick={onGenerate}
          disabled={loading}
          className="h-full inline-flex items-center px-8 border border-transparent text-xs uppercase tracking-wider font-bold rounded-full shadow-md text-[#F8F7F3] bg-[#5A6355] hover:bg-[#4A5246] focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {loading ? (
            <>
              <svg
                aria-label="Loading"
                className="animate-spin -ml-1 mr-3 h-5 w-5 text-[#F8F7F3]"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
              Memproses Data...
            </>
          ) : (
            <>
              <Sparkle className="w-4 h-4 mr-2" /> Generate Timesheet
            </>
          )}
        </button>
      </div>
      <div id="preview" />
    </div>
  );
};

export default ConfigurationPanel;
